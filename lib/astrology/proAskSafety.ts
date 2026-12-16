/**
 * Astrology Studio Ask MAIA: when a question gets the fixed safety reply, and
 * what safety context MAIA is given otherwise. Server only: it reads the shared
 * safety check, which imports the database layer. proAskMaiaSections is also
 * imported by browser components, so this logic must not live there.
 */
import 'server-only';
import { analyzeSafetyCues } from '@/lib/comms/SafetyService';
import { CRISIS_ADDENDUM, addendumFor, assessCrisis } from '@/lib/safety/crisisAssessment';
import { thirdPersonConcern } from './proAskMaiaSections';

/**
 * Whether a Studio question gets the fixed safety reply instead of MAIA.
 *
 * Only real crisis wording does: the shared check's crisis tier, a CLEAR
 * crisis assessment, or third-person concern about a client. The shared
 * check's softer "red" words ("giving up", "trapped", "empty", "disappear")
 * are everyday chart language, and a beta tester describing who she wants to
 * help ("aging people giving up on life") was handed a crisis script
 * (2026-12-14). Those questions now reach MAIA, whose prompt already says to
 * meet distress warmly and point to people. False positives are a safety
 * cost (SAFETY-CRISIS-01).
 */
export function proAskNeedsSafetyReply(question: string): boolean {
  return analyzeSafetyCues(question).severity === 'crisis'
    || assessCrisis(question).tier === 'clear'
    || thirdPersonConcern(question);
}

/**
 * Safety context for MAIA when a question reaches her with softer distress
 * language (SAFETY-CRISIS-01, ambiguous tier): she answers, and asks gently and
 * directly. The canonical assessment's own guidance when it sees an ambiguous
 * signal; otherwise its ambiguous guidance when the shared check's softer words
 * appear ("I can't see a way out", "she's giving up on life").
 */
export function proAskSafetyAddendum(question: string): string | undefined {
  const assessment = assessCrisis(question);
  if (assessment.tier === 'ambiguous') return addendumFor(assessment);
  if (analyzeSafetyCues(question).severity === 'red') return CRISIS_ADDENDUM.ambiguous;
  return undefined;
}
