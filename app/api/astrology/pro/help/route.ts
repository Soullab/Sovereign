/**
 * "How do I…?" — MAIA's chartless help inside Astrology Pro
 * (ASTRO-PRO-MAIA-GUIDE-R2; spec ASTRO-PRO-MAIA-GUIDE-01 §4 route H1).
 *
 * POST /api/astrology/pro/help
 * body: { question, history? }   — nothing else is accepted.
 *
 * MAIA answers questions from the Pro guide and automatically loads no chart
 * or saved member memory. It refuses all body keys except question/history;
 * earlier turns may only contain q/a. Typed question/history strings can
 * contain personal details and are sent to the AI provider as entered.
 * Only Pro access is read for the member.
 *
 * Same access as Pro Ask (`resolveProOwner`: the verified session member, the
 * founder or an audited grant). A question showing crisis or serious distress
 * gets the fixed reply and MAIA is not asked. Nothing is stored or logged but
 * the fact of an answer.
 *
 * The Pro Help path is explicitly mapped in the access matrix (D-05 / #2242).
 * The server-side Pro owner check remains mandatory.
 */
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getLLMProvider } from '@/lib/consciousness/LLMProvider';
import { askSafetyGate, withSafetyAddendum } from '@/lib/astrology/askSafetyGate';
import { crisisLogLine } from '@/lib/safety/crisisAssessment';
import { ASK_MAIA_MAX_QUESTION, plainAnswer } from '@/lib/astrology/proAskMaia';
import {
  PRO_ASK_HISTORY_MAX, PRO_ASK_HISTORY_TURN_MAX, PRO_ASK_SAFETY_REPLY,
} from '@/lib/astrology/proAskMaiaSections';
import { PRO_HELP_KEYS, PRO_HELP_TURN_KEYS, proHelpEnabled, proHelpSystemPrompt } from '@/lib/astrology/proHelp';
import { PRO_RESPONSE_HEADERS, proError, proOwnerStillCurrent, resolveProOwner } from '@/lib/astrology/proRouteAccess';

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

const onlyKeys = (value: object, keys: readonly string[]) => Object.keys(value).every((k) => keys.includes(k));

export async function POST(request: NextRequest) {
  // Held off until the founder turns it on (see proHelpEnabled). Answers before
  // any session, body or model work.
  if (!proHelpEnabled(process.env)) return proError(404, 'not_found');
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
  // Structural: nothing but the question and this visit's earlier turns.
  if (!onlyKeys(input, PRO_HELP_KEYS)) return proError(400, 'unexpected_field');
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (!question) return proError(400, 'question_required');
  if (question.length > ASK_MAIA_MAX_QUESTION) return proError(400, 'question_too_long');

  // Earlier turns of this visit, from the page. Bounded; nothing is stored here.
  const history: Array<{ q: string; a: string }> = [];
  if (input.history !== undefined) {
    if (!Array.isArray(input.history) || input.history.length > PRO_ASK_HISTORY_MAX) return proError(400, 'history_unsupported');
    for (const turn of input.history) {
      if (!turn || typeof turn !== 'object' || Array.isArray(turn) || !onlyKeys(turn, PRO_HELP_TURN_KEYS)) {
        return proError(400, 'history_unsupported');
      }
      const { q, a } = turn as { q?: unknown; a?: unknown };
      if (typeof q !== 'string' || typeof a !== 'string' || !q.trim() || !a.trim() ||
          q.length > ASK_MAIA_MAX_QUESTION || a.length > PRO_ASK_HISTORY_TURN_MAX) return proError(400, 'history_unsupported');
      history.push({ q: q.trim(), a: a.trim() });
    }
  }

  if (!allowed(owner.memberId)) return proError(429, 'slow_down');

  // Safety first: MAIA is not asked when a question shows crisis or serious distress.
  // PA26-15 G-7: the canonical SAFETY-CRISIS-01 detector plus the earlier checks.
  const safety = askSafetyGate(question);
  if (safety.assessment.tier !== 'none') console.log(crisisLogLine(safety.assessment, 'astrology/pro/help'));
  if (safety.divert) {
    console.log('[astrology/pro/help] safety reply given');
    return NextResponse.json({ answer: PRO_ASK_SAFETY_REPLY, safety: true }, { headers: PRO_RESPONSE_HEADERS });
  }

  try {
    const llm = await getLLMProvider().generateSimple({
      tier: 'core',
      systemPrompt: withSafetyAddendum(proHelpSystemPrompt({ continuing: history.length > 0 }), safety),
      messages: [
        ...history.flatMap((turn) => [{ role: 'user' as const, content: turn.q }, { role: 'assistant' as const, content: turn.a }]),
        { role: 'user', content: question },
      ],
      maxTokens: 500,
      temperature: 0.4,
      // As with Pro Ask: under LOCAL_TIER_ENABLED the local model can stall.
      forceClaude: true,
    });
    if (!(await proOwnerStillCurrent(request, owner.memberId))) return proError(401, 'session_changed');
    // Privacy: record only that a question was answered, never its content.
    console.log('[astrology/pro/help] answered');
    const answer = plainAnswer(llm.text || '');
    if (!answer) return proError(503, 'no_answer');
    return NextResponse.json({ answer }, { headers: PRO_RESPONSE_HEADERS });
  } catch {
    return proError(503, 'help_unavailable');
  }
}
