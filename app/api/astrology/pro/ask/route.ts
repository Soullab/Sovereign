/**
 * Ask MAIA about a section of Pro (founder request 2026-11-07).
 *
 * POST /api/astrology/pro/ask
 * body: { section, subject, other?, houseSystem?, at?, dayStart?, direction?, question,
 *         mode?, view?, point?, subjectKey?, threadId?, keep? }
 *
 * Kept conversations (founder ruling 2026-11-22, ASTRO-PRO-KEEP spec): Keep is
 * ON by default. After a normal answer the question and answer are stored in
 * the member's own thread for `subjectKey` and `threadId` is returned. With
 * `keep: false` nothing is stored. A storage failure never fails the answer
 * (`kept: false`). Safety replies are never stored.
 *
 * From the cockpit's MAIA dock: `mode: 'mentor'` asks MAIA to teach a technique
 * instead of reading the chart; `view` (one of a fixed list) and `point` (a
 * body of this chart) tell MAIA what the astrologer has open. Neither carries
 * free text into the prompt.
 *
 * A conversation, not single questions: `history` carries the earlier turns
 * from the page, `depth: 'deep'` asks for a
 * fuller answer, and `include` widens a natal question to the other systems.
 *
 * Recall (ASTRO-PRO-KEEP Phase 2, founder ruling 2026-11-23): with Keep on, MAIA
 * also receives the caller's earlier kept exchanges about the same single chart
 * from its other sections — verbatim, dated, bounded, framed as readings at the
 * time. A client's conversations inform only that client's chart; they never
 * reach memory atoms or another chart.
 *
 * `personal: true` (founder ruling 2026-11-09) lets MAIA read the astrologer's
 * OWN chart alongside what they have chosen to keep with MAIA: their kept
 * memory atoms, under each atom's own return consent. It is refused for a
 * saved chart or a second chart: a client has not consented to their chart
 * sitting beside the astrologer's memory. Memory flows into this answer only;
 * this route writes no chart material to memory. The other direction (R4F,
 * #1817) is open for the own chart only, one exchange at a time, by the member's
 * "Keep with MAIA" press: POST /api/astrology/pro/conversation/carry.
 *
 * Only chart ids travel; the server reads the verified owner's birth details,
 * recalculates the section and gives MAIA its facts — never a name, birth
 * date, time or place. Nothing is logged but the fact of an answer; the
 * conversation itself is stored only while Keep is on (above).
 * A question showing crisis or serious distress gets a fixed reply and MAIA is
 * not asked.
 */
export const dynamic = 'force-dynamic';

/** Kept atoms read to find the eight from beyond Pro Astrology (Kelly, 2026-11-24). */
const PERSONAL_ATOM_POOL = 40;
const PERSONAL_ATOM_LIMIT = 8;

import { NextRequest, NextResponse } from 'next/server';
import { getLLMProvider } from '@/lib/consciousness/LLMProvider';
import { analyzeSafetyCues } from '@/lib/comms/SafetyService';
import { admitProCalculation } from '@/lib/astrology/proCalculationPolicy';
import { calculateBirthChart, calculateTransits } from '@/lib/astrology/proEphemerisCalculator';
import { chartBodies } from '@/lib/astrology/proChartGeometry';
import { calculateDeclinations, declinationPairs } from '@/lib/astrology/proDeclinations';
import { transitBodies, transitToNatalAspects } from '@/lib/astrology/proTransits';
import { chartAsOuterRing, compositeChart, crossAspects } from '@/lib/astrology/proComparison';
import { calculateFourPillars } from '@/lib/astrology/proFourPillars';
import { traditionalMaya } from '@/lib/astrology/proTraditionalMaya';
import { PRO_SYSTEMS_AYANAMSAS, calculateProOtherSystems } from '@/lib/astrology/proOtherSystems';
import type { AyanamsaType } from '@/lib/astrology/types/vedic';
import { PROGRESSION_MAX_YEARS, progressedFacts, progressedMoment, progressionsOverPeriod } from '@/lib/astrology/proProgressionFacts';
import type { HouseSystem } from '@/lib/astrology/proEphemerisCalculator';
import { loadSubjectBirth } from '@/lib/astrology/proSubjectBirth';
import { ASK_MAIA_MAX_QUESTION, plainAnswer } from '@/lib/astrology/proAskMaia';
import { SKY_STAMP_LENGTH, splitSkyStamp, stampSkyMoment } from '@/lib/astrology/proSkyStamp';
import { timedTransitFacts } from '@/lib/astrology/proTransitTiming';
import { RETURN_BODIES, findReturn, geocentricLongitude, utcParts, type ReturnBody } from '@/lib/astrology/proDerivedMoments';
import {
  LIFE_CONTEXT_MAX, PRO_ASK_SAFETY_REPLY, PRO_DEEP_CONTEXT_NOTE, chartFacts, declinationFacts, isProAskView, mayaFacts, proDeepSystemPrompt, contactFacts, fourPillarsFacts, isProAskSection, mayanFacts, proAskSystemPrompt, vedicFacts, PRO_ASK_HISTORY_MAX, PRO_ASK_HISTORY_TURN_MAX, thirdPersonConcern,
} from '@/lib/astrology/proAskMaiaSections';
import { proAskNeedsSafetyReply, proAskSafetyAddendum } from '@/lib/astrology/proAskSafety';
import { PRO_RESPONSE_HEADERS, proError, proOwnerStillCurrent, resolveProOwner } from '@/lib/astrology/proRouteAccess';
import type { SavedChartBirth } from '@/lib/astrology/proSavedCharts';
import { PRO_SUBJECT_KEY_MAX, appendExchange, isThreadId, openThread, ownsKeptThread, recallSubjectExchanges, type RecalledExchange } from '@/lib/astrology/proConversationStore';
import { formatAtomsForPrompt, loadMemberMemoryAtomsForPrompt } from '@/lib/maia/memoryAtomsLoader';
import { houseSystemLabel } from '@/lib/astrology/proAstrologyKnowledge';
import { extractShow, parseFocus, resolveFocus } from '@/lib/astrology/proAskFocus';
import { loadSpiralState } from '@/lib/consciousness/spiralStatePersistence';
import { spiralFieldLine } from '@/lib/astrology/proAskMaiaSections';

// A short per-member limit (in memory) so a runaway loop cannot spend MAIA.
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 10;
const rate = new Map<string, { count: number; resetAt: number }>();
function allowed(memberId: string): boolean {
  const now = Date.now();
  for (const [k, v] of rate) if (now > v.resetAt) rate.delete(k);
  const entry = rate.get(memberId);
  if (!entry || now > entry.resetAt) { rate.set(memberId, { count: 1, resetAt: now + RATE_WINDOW_MS }); return true; }
  if (entry.count >= RATE_MAX) return false;
  entry.count += 1;
  return true;
}

const KEYS = ['section', 'subject', 'other', 'houseSystem', 'at', 'from', 'dayStart', 'direction', 'question', 'include', 'lifeContext', 'mode', 'view', 'point', 'personal', 'history', 'depth', 'ayanamsa', 'subjectKey', 'threadId', 'keep', 'focus', 'returnBody'];
const DEEP_PARTS = ['four-pillars', 'maya', 'progressions'];

/** Appends server-authored safety context for this turn, when there is any. */
function withSafetyContext(prompt: string, addendum: string | undefined): string {
  return addendum ? `${prompt}\n\n${addendum}` : prompt;
}

export async function POST(request: NextRequest) {
  const owner = await resolveProOwner(request, true);
  if (!owner.ok) return owner.response;

  let input: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return proError(400, 'invalid_request');
    input = parsed as Record<string, unknown>;
  } catch {
    return proError(400, 'invalid_request');
  }
  if (Object.keys(input).some((k) => !KEYS.includes(k))) return proError(400, 'unexpected_field');
  const section = input.section;
  if (!isProAskSection(section)) return proError(400, 'section_unsupported');
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (!question) return proError(400, 'question_required');
  if (question.length > ASK_MAIA_MAX_QUESTION) return proError(400, 'question_too_long');
  const houseSystem = input.houseSystem ?? 'porphyry';
  const at = input.at === undefined ? new Date() : new Date(String(input.at));
  if (Number.isNaN(at.getTime())) return proError(400, 'invalid_moment');
  const dayStart = input.dayStart === 'zi-hour' ? 'zi-hour' : 'midnight';
  const direction = input.direction === 'forward' || input.direction === 'backward' ? input.direction : null;
  const include = Array.isArray(input.include) ? input.include : [];
  if (include.some((part) => !DEEP_PARTS.includes(part as string))) return proError(400, 'include_unsupported');
  const lifeContext = typeof input.lifeContext === 'string' ? input.lifeContext.trim() : '';
  if (input.lifeContext !== undefined && section !== 'deep') return proError(400, 'unexpected_field');
  if (lifeContext.length > LIFE_CONTEXT_MAX) return proError(400, 'life_context_too_long');
  // A period for progressions: from a date to the chosen date, at most ten years.
  const from = input.from === undefined ? null : new Date(String(input.from));
  if (from && (Number.isNaN(from.getTime()) || from.getTime() >= at.getTime() ||
      at.getTime() - from.getTime() > PROGRESSION_MAX_YEARS * 365.25 * 86_400_000)) {
    return proError(400, 'invalid_period');
  }
  // A return chosen in Progressions goes with a progressions question only.
  if (input.returnBody !== undefined && (section !== 'progressed' || !RETURN_BODIES.includes(input.returnBody as ReturnBody))) {
    return proError(400, 'return_body_invalid');
  }
  const returnBody = input.returnBody as ReturnBody | undefined;
  // The dock's mode and place. Both are closed lists; a point is checked against the chart below.
  if (input.mode !== undefined && input.mode !== 'ask' && input.mode !== 'mentor') return proError(400, 'mode_unsupported');
  const mode = input.mode === 'mentor' ? 'mentor' : 'ask';
  if (input.view !== undefined && !isProAskView(input.view)) return proError(400, 'view_unsupported');
  const view = isProAskView(input.view) ? input.view : undefined;
  if (input.point !== undefined && typeof input.point !== 'string') return proError(400, 'point_unsupported');
  if ((mode === 'mentor' || view || input.point !== undefined) && section === 'deep') return proError(400, 'unexpected_field');
  // An aspect, declination pair or house in hand: shape here, found in the chart below.
  const focusIn = parseFocus(input.focus);
  if (focusIn === 'invalid') return proError(400, 'focus_unsupported');
  if (focusIn && (section === 'deep' || section === 'biwheel' || section === 'composite' || section === 'vedic' || section === 'mayan' || section === 'four-pillars')) {
    return proError(400, 'unexpected_field');
  }
  if (input.ayanamsa !== undefined && !PRO_SYSTEMS_AYANAMSAS.includes(input.ayanamsa as AyanamsaType)) return proError(400, 'ayanamsa_unsupported');
  const ayanamsa = (input.ayanamsa ?? 'lahiri') as AyanamsaType;
  if (input.depth !== undefined && input.depth !== 'brief' && input.depth !== 'deep') return proError(400, 'depth_unsupported');
  const depth = input.depth === 'deep' ? 'deep' : 'brief';
  // Earlier turns of this visit, from the page. Bounded; nothing is stored here.
  const history: Array<{ q: string; a: string }> = [];
  if (input.history !== undefined) {
    if (!Array.isArray(input.history) || input.history.length > PRO_ASK_HISTORY_MAX || section === 'deep') return proError(400, 'history_unsupported');
    for (const turn of input.history) {
      const q = (turn as { q?: unknown })?.q;
      const a = (turn as { a?: unknown })?.a;
      if (typeof q !== 'string' || typeof a !== 'string' || !q.trim() || !a.trim() ||
          // A transit turn carries its moment in front; only the member's words count toward the limit.
          splitSkyStamp(q).text.length > ASK_MAIA_MAX_QUESTION || q.length > ASK_MAIA_MAX_QUESTION + SKY_STAMP_LENGTH ||
          a.length > PRO_ASK_HISTORY_TURN_MAX) return proError(400, 'history_unsupported');
      history.push({ q: q.trim(), a: a.trim() });
    }
  }
  // Kept conversation: Keep is on unless the member turned it off.
  if (input.keep !== undefined && typeof input.keep !== 'boolean') return proError(400, 'keep_unsupported');
  const keep = input.keep !== false;
  if (input.subjectKey !== undefined && (typeof input.subjectKey !== 'string' || !input.subjectKey || input.subjectKey.length > PRO_SUBJECT_KEY_MAX)) {
    return proError(400, 'subject_key_invalid');
  }
  if (input.threadId !== undefined && !isThreadId(input.threadId)) return proError(400, 'thread_invalid');
  const subjectKey = typeof input.subjectKey === 'string' ? input.subjectKey : null;
  const twoCharts = section === 'biwheel' || section === 'composite';
  // What MAIA knows of the astrologer goes only with the astrologer's own chart.
  if (input.personal !== undefined && typeof input.personal !== 'boolean') return proError(400, 'personal_unsupported');
  const personal = input.personal === true;
  if (personal && (input.subject !== 'own' || twoCharts || section === 'deep')) return proError(400, 'personal_own_chart_only');
  if (twoCharts && input.other === undefined) return proError(400, 'second_chart_required');
  if (!twoCharts && input.other !== undefined) return proError(400, 'unexpected_field');
  // The kept thread's key must name the chart(s) this answer is computed from. The
  // server binds it here, never trusting the browser's label: a carry into MAIA's
  // memory (own chart, one chart) and per-chart recall both rest on the stored key.
  if (subjectKey !== null) {
    const expected = typeof input.subject === 'string' && (!twoCharts || typeof input.other === 'string')
      ? `ask.${section}.${input.subject}.${twoCharts ? input.other : ''}`
      : null;
    if (subjectKey !== expected) return proError(400, 'subject_key_mismatch');
  }

  if (!allowed(owner.memberId)) return proError(429, 'slow_down');

  // Safety first: MAIA is not asked when a question shows crisis or serious distress.
  if (proAskNeedsSafetyReply(question)) {
    console.log('[astrology/pro/ask] safety reply given');
    return NextResponse.json({ answer: PRO_ASK_SAFETY_REPLY, safety: true }, { headers: PRO_RESPONSE_HEADERS });
  }

  try {
    const chartOf = async (subject: unknown) => {
      const loaded = await loadSubjectBirth(owner.memberId, subject);
      if (!loaded.ok) return { ok: false as const, status: loaded.status, error: loaded.error };
      const admitted = admitProCalculation({ ...loaded.birth, houseSystem });
      if (!admitted.ok) return { ok: false as const, status: 422, error: admitted.error };
      return {
        ok: true as const, birth: loaded.birth as SavedChartBirth,
        utc: admitted.verifiedUtc, chart: await calculateBirthChart(admitted.birthData),
      };
    };
    const first = await chartOf(input.subject);
    if (!first.ok) return proError(first.status, first.error);
    const second = twoCharts ? await chartOf(input.other) : null;
    if (second && !second.ok) return proError(second.status, second.error);

    // Only a body that is in this chart may be named to MAIA as the selected point.
    const point = typeof input.point === 'string'
      ? chartBodies(first.chart).find((b) => b.name === input.point)?.name : undefined;
    if (input.point !== undefined && !point) return proError(400, 'point_unsupported');
    // Only an item found in this chart may be named to MAIA as what is selected.
    const parallels = focusIn?.kind === 'parallel' ? declinationPairs(calculateDeclinations(first.utc)) : [];
    const focus = focusIn ? resolveFocus(focusIn, first.chart, parallels) ?? undefined : undefined;
    if (focusIn && !focus) return proError(400, 'focus_unsupported');
    // MAIA can point at the natal wheel when the answer is about the natal chart.
    const canShow = section === 'natal' || section === 'transits' || section === 'progressed';

    const place = { lat: first.birth.location.lat, lng: first.birth.location.lng };
    const birthUtc = new Date(first.utc);
    // The sky at the chosen moment and a day either side: positions, phase and about-exact dates (M3).
    const transitPart = async () => {
      const dayMs = 86_400_000;
      const [now, before, after] = await Promise.all([
        calculateTransits(at), calculateTransits(new Date(at.getTime() - dayMs)), calculateTransits(new Date(at.getTime() + dayMs)),
      ]).then((skies) => skies.map(transitBodies));
      const natalBodies = chartBodies(first.chart);
      return timedTransitFacts(transitToNatalAspects(now, natalBodies, 2), { before, now, after }, first.chart, natalBodies, at);
    };
    // Progressions and solar arcs at the chosen date, and over the period when one is given.
    const progressionPart = async () => {
      if (at.getTime() < birthUtc.getTime()) return 'Progressions: the chosen date is before birth.';
      const lines = [progressedFacts(await progressedMoment(first.chart, birthUtc, at, place, houseSystem as HouseSystem))];
      if (from) {
        const start = new Date(Math.max(from.getTime(), birthUtc.getTime()));
        lines.push(await progressionsOverPeriod(first.chart, birthUtc, start, at, place, houseSystem as HouseSystem));
      }
      return lines.join('\n');
    };
    // The return the astrologer chose in Progressions (M3): the first one on or after the date,
    // cast for the birth place as the Progressions panel casts it.
    const returnPart = async (body: ReturnBody) => {
      const label = body === 'Sun' ? 'Solar return' : body === 'Moon' ? 'Lunar return' : `${body} return`;
      const instant = findReturn(body, geocentricLongitude(body, birthUtc), at);
      if (!instant) return `${label}: none found in the search window after ${at.toISOString().slice(0, 10)}.`;
      const when = utcParts(instant);
      const admitted = admitProCalculation({
        date: when.date, time: when.time, location: { lat: place.lat, lng: place.lng, timezone: 'Etc/UTC' }, houseSystem,
      });
      if (!admitted.ok) return `${label}: the chart could not be cast.`;
      const chart = await calculateBirthChart(admitted.birthData);
      return chartFacts(chart, `${label} on ${instant.toISOString().slice(0, 16).replace('T', ' ')} UTC, cast for the birth place`,
        { houseSystem: houseLabel });
    };

    // One chart's facts: its cusps are named by the system they were cast in, and a
    // question (not the deep reading) also carries the chart's Spiralogic view.
    const houseLabel = houseSystemLabel(houseSystem);
    const factsOf = (chart: typeof first.chart, heading: string) =>
      chartFacts(chart, heading, { houseSystem: houseLabel, spiralogic: section !== 'deep' });

    let facts: string;
    if (section === 'progressed') {
      facts = `${factsOf(first.chart, 'Natal chart')}\n${await progressionPart()}`;
      if (returnBody) facts += `\n${await returnPart(returnBody)}`;
    } else if (section === 'deep') {
      const parts = [factsOf(first.chart, 'Natal chart')];
      if (input.at !== undefined) parts.push(await transitPart());
      if (include.includes('four-pillars')) {
        const fp = calculateFourPillars(new Date(first.utc), first.birth.date, first.birth.time.slice(0, 5), dayStart);
        parts.push(`Chinese Four Pillars:\n${fourPillarsFacts(fp, direction)}`);
      }
      if (include.includes('progressions')) parts.push(await progressionPart());
      if (include.includes('maya')) {
        parts.push(mayaFacts(traditionalMaya(first.birth.date), 'Birth'));
        if (input.at !== undefined) parts.push(mayaFacts(traditionalMaya(at.toISOString().slice(0, 10)), 'Chosen date'));
      }
      facts = parts.join('\n');
    } else if (section === 'natal' || section === 'transits') {
      // Natal includes transits only when the astrologer chose a date; Transits always does.
      facts = section === 'natal' && input.at === undefined
        ? factsOf(first.chart, 'Natal chart')
        : `${factsOf(first.chart, 'Natal chart')}\n${await transitPart()}`;
      // A broad question may draw the other systems in, as the deep reading does.
      if (include.includes('four-pillars')) {
        const fp = calculateFourPillars(new Date(first.utc), first.birth.date, first.birth.time.slice(0, 5), dayStart);
        facts += `\nChinese Four Pillars:\n${fourPillarsFacts(fp, direction)}`;
      }
      if (include.includes('progressions')) facts += `\n${await progressionPart()}`;
      if (include.includes('maya')) facts += `\n${mayaFacts(traditionalMaya(first.birth.date), 'Birth')}`;
    } else if (section === 'vedic' || section === 'mayan') {
      const systems = await calculateProOtherSystems(first.birth, first.utc, ayanamsa, dayStart);
      facts = section === 'vedic' ? vedicFacts(systems.vedic) : mayanFacts(systems.mayan);
    } else if (section === 'biwheel' && second?.ok) {
      const contacts = crossAspects(chartBodies(first.chart), chartAsOuterRing(second.chart), 3);
      facts = `${factsOf(first.chart, 'First chart')}\n${factsOf(second.chart, 'Second chart')}\n${contactFacts(contacts)}`;
    } else if (section === 'composite' && second?.ok) {
      const composite = compositeChart(first.chart, second.chart);
      if (!composite) return proError(422, 'composite_unavailable');
      facts = chartFacts(composite, 'Composite chart (midpoints, equal houses from the composite Ascendant)',
        { houseSystem: houseSystemLabel('equal'), spiralogic: true });
    } else {
      const fp = calculateFourPillars(new Date(first.utc), first.birth.date, first.birth.time.slice(0, 5), dayStart);
      facts = fourPillarsFacts(fp, direction);
    }

    // What the open view adds to the facts, where MAIA can be given it.
    if (view === 'aspects' || focusIn?.kind === 'parallel') facts += `\n${declinationFacts(calculateDeclinations(first.utc))}`;
    if (view === 'mayan') facts += `\n${mayaFacts(traditionalMaya(first.birth.date), 'Birth')}`;

    // What the astrologer has kept with MAIA, under each atom's own return consent.
    let kept = '';
    let keptCount = 0;
    let field = '';
    if (personal) {
      // Kelly, 2026-11-24 ("quick fix now"): the eight places go to the member's wider
      // MAIA memory. Their Pro "Keep with MAIA" exchanges are left out here because
      // they already return through the per-chart recall below, and as the newest
      // keeps they otherwise filled nearly every place. The fuller connection
      // (relevance-chosen, across MAIA's layers) belongs to the pattern-matching lane.
      const atoms = (await loadMemberMemoryAtomsForPrompt(owner.memberId, PERSONAL_ATOM_POOL))
        .filter((atom) => atom.sourceType !== 'astro_pro_exchange')
        .slice(0, PERSONAL_ATOM_LIMIT);
      keptCount = atoms.length;
      kept = formatAtomsForPrompt(atoms);
      // Where the member stands in their wider work with MAIA: structural position only, never content.
      try {
        const spiral = await loadSpiralState(owner.memberId);
        if (spiral) field = spiralFieldLine(spiral);
      } catch {
        field = '';
      }
    }

    // Earlier kept conversations about this same chart, from its other sections
    // (ASTRO-PRO-KEEP Phase 2, ruling (c)): per chart only, one chart only, never a
    // two-chart thread, never another chart's. The chart was verified as the
    // caller's own above. Recall never fails the answer.
    let recalled: RecalledExchange[] = [];
    if (keep && subjectKey && !twoCharts && section !== 'deep' && mode !== 'mentor' && typeof input.subject === 'string') {
      try {
        recalled = await recallSubjectExchanges(owner.memberId, input.subject, subjectKey);
      } catch {
        recalled = [];
      }
    }

    const deep = section === 'deep';
    // A transit question is about one moment of sky: it carries that moment, to MAIA and into the kept thread (M2).
    const skyMoment = section === 'transits' && input.at !== undefined;
    const asked = skyMoment ? stampSkyMoment(question, at) : question;
    const llm = await getLLMProvider().generateSimple({
      tier: deep ? 'deep' : 'core',
      systemPrompt: withSafetyContext(deep ? proDeepSystemPrompt(facts, lifeContext || null) : proAskSystemPrompt(section, facts, { mode, view, point, focus, canShow, depth, continuing: history.length > 0, skyMoment, personal: personal ? { field, kept } : undefined, ownChart: input.subject === 'own', keeping: Boolean(keep && subjectKey), recalled }), proAskSafetyAddendum(question)),
      messages: [
        ...history.flatMap((turn) => [{ role: 'user' as const, content: turn.q }, { role: 'assistant' as const, content: turn.a }]),
        { role: 'user', content: asked },
      ],
      maxTokens: deep ? 2400 : depth === 'deep' ? 1600 : mode === 'mentor' ? 750 : 600,
      temperature: 0.6,
      // As with Soul Portrait: a professional reading goes to Claude. Under
      // LOCAL_TIER_ENABLED the deep tier would wait five minutes on the local
      // model before falling back (production witness 2026-11-08).
      forceClaude: true,
    });
    if (!(await proOwnerStillCurrent(request, owner.memberId))) return proError(401, 'session_changed');
    // Privacy: record only that a question was answered, never its content.
    console.log('[astrology/pro/ask] answered');
    // The SHOW line becomes checked highlights and leaves the answer before it is
    // shown, kept or carried; it is removed even where highlights are not offered.
    // The aspect in hand was found in this chart and named to MAIA, so she may show it too.
    const handAspect = focus && focusIn?.kind === 'aspect'
      ? (() => {
        const found = (first.chart.aspects || []).find((x) =>
          (!focusIn.type || x.type === focusIn.type) &&
          ((x.planet1 === focusIn.a && x.planet2 === focusIn.b) || (x.planet1 === focusIn.b && x.planet2 === focusIn.a)));
        const type = found?.type ?? focusIn.type;
        return type ? { a: focusIn.a, b: focusIn.b, type } : null;
      })()
      : null;
    const shown = extractShow(llm.text || '', first.chart, handAspect);
    const show = canShow && !deep ? shown.show : [];
    const answer = plainAnswer(shown.answer);
    if (!answer) return proError(503, 'no_answer');
    // A life story that mentions risk does not stop the reading; it opens with where to turn.
    const contextConcern = deep && lifeContext && (thirdPersonConcern(lifeContext) ||
      ['crisis', 'red'].includes(String(analyzeSafetyCues(lifeContext).severity)));
    const finalAnswer = contextConcern ? `${PRO_DEEP_CONTEXT_NOTE}\n\n${answer}` : answer;
    // Keep: store the exchange in the member's own thread. Never fails the answer.
    let keptFields: { threadId?: string; kept?: boolean; turnIndex?: number } = {};
    if (keep && subjectKey) {
      try {
        let threadId: string | null = null;
        if (typeof input.threadId === 'string') {
          threadId = (await ownsKeptThread(input.threadId, owner.memberId, subjectKey)) ? input.threadId : null;
        }
        if (!threadId) threadId = await openThread(owner.memberId, subjectKey);
        const turnIndex = await appendExchange(threadId, owner.memberId, asked, finalAnswer);
        keptFields = turnIndex !== false ? { threadId, kept: true, turnIndex } : { kept: false };
      } catch {
        console.log('[astrology/pro/ask] keep failed');
        keptFields = { kept: false };
      }
    }
    return NextResponse.json({ answer: finalAnswer, ...(show.length ? { show } : {}), ...keptFields, ...(personal ? { keptUsed: keptCount } : {}), ...(recalled.length ? { recalledUsed: recalled.length } : {}) },
      { headers: PRO_RESPONSE_HEADERS });
  } catch {
    // Exception text may contain birth inputs; never log or return it.
    return proError(503, 'ask_unavailable');
  }
}
