/**
 * PA26-15 G-7 — one safety gate for the Astrology Ask MAIA surfaces
 * (Pro ask, Pro help, shared-chart ask).
 *
 * These surfaces used only `analyzeSafetyCues` (a comms-flagging pattern list),
 * so statements SAFETY-CRISIS-01 rates CLEAR (for example an overdose already
 * taken) reached the model with no deterministic referral. This gate adds the
 * canonical detector, `assessCrisis`, and keeps the earlier checks:
 *
 *   - CLEAR (assessCrisis), or crisis/red (analyzeSafetyCues), or third-person
 *     concern → the fixed safety reply. MAIA is not asked.
 *   - AMBIGUOUS (assessCrisis) → MAIA answers, with the canonical ambiguous
 *     safety context added to its system prompt (no script, gentle check-in),
 *     exactly as on the main MAIA paths. Turning AMBIGUOUS into a fixed script
 *     is the design the SAFETY-CRISIS-01 ruling rejects (defeat candidate DC-3).
 *   - Otherwise → MAIA answers as before.
 *
 * Pure apart from the imported pure detectors. Returns no member text.
 */
import { analyzeSafetyCues } from '@/lib/comms/SafetyService';
import { assessCrisis, CRISIS_ADDENDUM, type CrisisAssessment } from '@/lib/safety/crisisAssessment';
import { thirdPersonConcern } from './proAskMaiaSections';

export type AskSafetyGate =
  | { divert: true; assessment: CrisisAssessment }
  | { divert: false; assessment: CrisisAssessment; addendum: string | null };

export function askSafetyGate(question: string): AskSafetyGate {
  const assessment = assessCrisis(question);
  const cues = analyzeSafetyCues(question);
  if (
    assessment.tier === 'clear' ||
    cues.severity === 'crisis' ||
    cues.severity === 'red' ||
    thirdPersonConcern(question)
  ) {
    return { divert: true, assessment };
  }
  return {
    divert: false,
    assessment,
    addendum: assessment.tier === 'ambiguous' ? CRISIS_ADDENDUM.ambiguous : null,
  };
}

/** The system prompt with the ambiguous safety context appended, when there is one. */
export function withSafetyAddendum(systemPrompt: string, gate: AskSafetyGate): string {
  return !gate.divert && gate.addendum ? `${systemPrompt}\n\n${gate.addendum}` : systemPrompt;
}
