// Astrology Studio stewardship evidence definitions.
// Contract: docs/programme/ASTROLOGY-STUDIO-RELEASE-EVIDENCE-01.md (founder-ratified 2026-11-30).
// Static configuration by design. Nothing here computes a metric: every gate and
// metric is grey until evidence is recorded for the exact candidate.

export type AstrologyStudioGateId =
  | 'G0' | 'G1' | 'G2' | 'G3' | 'G4' | 'G5'
  | 'G6' | 'G7' | 'G8' | 'G9' | 'G10';

export type StewardshipStatus = 'grey' | 'green' | 'amber' | 'red';

export const ASTROLOGY_STUDIO_RELEASE_STATUSES = [
  'draft', 'candidate', 'founder_witness', 'beta', 'released', 'held', 'rolled_back',
] as const;

/**
 * Contract §3. Any RED gate blocks cohort expansion (stopOnFail).
 * immediateStop marks the gates whose RED triggers stop / rollback assessment
 * (G0, G2, G3, G6, G9 as in Writer's Studio, plus G5 for a fabricated placement).
 */
export const ASTROLOGY_STUDIO_RELEASE_GATES: ReadonlyArray<{
  id: AstrologyStudioGateId;
  title: string;
  question: string;
  stopOnFail: boolean;
  immediateStop: boolean;
}> = [
  { id: 'G0', title: 'Identity', question: 'Are admission, test and deploy bound to the same exact candidate, engine identity and fixture set?', stopOnFail: true, immediateStop: true },
  { id: 'G1', title: 'Integrity', question: 'Do build, typecheck and required tests pass, including every astrology reference suite?', stopOnFail: true, immediateStop: false },
  { id: 'G2', title: 'Data', question: 'Are schema requirements known, applied and reversible, with a rollback for every astrology migration?', stopOnFail: true, immediateStop: true },
  { id: 'G3', title: 'Chart identity & consent', question: 'Is each chart bound to the right person, and is its context shared or recalled only with that chart’s consent?', stopOnFail: true, immediateStop: true },
  { id: 'G4', title: 'Continuity', question: 'Do charts, saved insights and the open conversation survive leaving and returning?', stopOnFail: true, immediateStop: false },
  { id: 'G5', title: 'Grounding', question: 'Is every chart claim MAIA makes traceable to a placement that was actually calculated, at the right level of certainty?', stopOnFail: true, immediateStop: true },
  { id: 'G6', title: 'Recovery', question: 'Can failures recover without losing member-saved material and without falsely reporting success?', stopOnFail: true, immediateStop: true },
  { id: 'G7', title: 'Experience', question: 'Can a member finish the promised journey without developer help, on desktop and on a physical phone?', stopOnFail: true, immediateStop: false },
  { id: 'G8', title: 'Observability', question: 'Will structural failures be visible without reading chart inputs, interpretations or conversations?', stopOnFail: true, immediateStop: false },
  { id: 'G9', title: 'Production', question: 'Is the exact tested artifact the artifact actually running?', stopOnFail: true, immediateStop: true },
  { id: 'G10', title: 'Return', question: 'Is rollback defined and witnessed well enough?', stopOnFail: true, immediateStop: false },
] as const;

/** Contract §4. North star plus trust registry T1–T10. */
export const ASTROLOGY_STUDIO_METRICS = [
  { id: 'meaningful_return_rate', code: 'NS', label: 'Meaningful Return', format: 'percent', hardRed: false },
  { id: 'calculation_integrity', code: 'T1', label: 'Calculation Integrity', format: 'percent', hardRed: true },
  { id: 'temporal_accuracy', code: 'T2', label: 'Temporal Accuracy', format: 'percent', hardRed: true },
  { id: 'chart_identity_incidents', code: 'T3', label: 'Chart Identity Incidents', format: 'count', hardRed: true },
  { id: 'interpretive_grounding', code: 'T4', label: 'Interpretive Grounding', format: 'percent', hardRed: true },
  { id: 'source_provenance', code: 'T5', label: 'Source Provenance', format: 'percent', hardRed: false },
  { id: 'contextual_continuity', code: 'T6', label: 'Contextual Continuity', format: 'percent', hardRed: false },
  { id: 'consent_incidents', code: 'T7', label: 'Consent Incidents', format: 'count', hardRed: true },
  { id: 'sovereignty_violations', code: 'T8', label: 'Sovereignty Violations', format: 'count', hardRed: true },
  { id: 'saved_material_loss_incidents', code: 'T9', label: 'Saved Material Loss', format: 'count', hardRed: true },
  { id: 'tradition_conflation', code: 'T10', label: 'Tradition Conflation', format: 'count', hardRed: false },
] as const;

export type AstrologyStudioMetricId = (typeof ASTROLOGY_STUDIO_METRICS)[number]['id'];

/** Contract §8. Synthetic or founder-own charts only; never real third-party birth data. */
export const ASTROLOGY_FOUNDER_WITNESS_STEPS = [
  'Open the exact production URL and confirm the runtime SHA matches the candidate.',
  'Enter Astrology Studio through the ordinary member door.',
  'Open an authorized chart (synthetic or your own; never a real third party’s).',
  'Check the calculated facts against an independent source.',
  'Explore natal and transit information.',
  'Explore a permitted relationship chart.',
  'Consult MAIA within current consent boundaries; note any placement it names that is not in the chart.',
  'Keep an insight.',
  'Leave the Studio, then return.',
  'Verify the chart, context and saved insight were restored.',
  'Exercise withdrawal, cancellation and recovery.',
  'Record PASS / FRICTION / FAIL plus the first falsifier encountered, on desktop and on a physical phone.',
] as const;

/**
 * ASTRO-METRICS-PRIVACY-01 (contract §6). Stewardship payloads are structural only.
 * Payload keys matching these patterns are refused at write time. This is a
 * guard against accidental capture, not a substitute for the rule itself.
 */
const FORBIDDEN_PAYLOAD_KEY_PATTERNS: ReadonlyArray<RegExp> = [
  /birth/i,
  /^(dob|tob|pob)$/i,
  /latitude|longitude|^lat$|^lng$|^lon$|coordinates?/i,
  /place_?of|birthplace|location/i,
  /chart_?id|member_?id|user_?id|person|partner|client_?name|^name$/i,
  /placement|positions?$|natal|ascendant/i,
  /prompt|response_?(text|body)|conversation|transcript|reading_?text|interpretation/i,
  /reflection|keep_?(text|content|body)|journal/i,
  /^(text|content|body)$/i,
];

/**
 * Contract §4 hard-red rules and "grey never means pass".
 * A recorded status can never be better than the evidence supports:
 *  - count metrics with hardRed: any value > 0 is RED;
 *  - percent metrics with hardRed: any numerator below its denominator is RED;
 *  - GREEN with no sample is downgraded to GREY.
 */
export function enforceMetricStatus(
  metricId: string,
  requested: StewardshipStatus,
  snapshot: { value: number | null; numerator: number | null; denominator: number | null; sampleCount: number },
): StewardshipStatus {
  const definition = ASTROLOGY_STUDIO_METRICS.find((metric) => metric.id === metricId);
  if (!definition) return 'grey';
  if (definition.hardRed) {
    if (definition.format === 'count' && snapshot.value !== null && snapshot.value > 0) return 'red';
    if (
      definition.format === 'percent'
      && snapshot.numerator !== null
      && snapshot.denominator !== null
      && snapshot.numerator < snapshot.denominator
    ) return 'red';
  }
  if (requested === 'green' && !(snapshot.sampleCount > 0)) return 'grey';
  return requested;
}

/** Returns the dotted paths of any forbidden keys found in a payload (depth-limited). */
export function findForbiddenPayloadKeys(payload: unknown, maxDepth = 6): string[] {
  const found: string[] = [];
  const walk = (value: unknown, path: string, depth: number) => {
    if (depth > maxDepth || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`, depth + 1));
      return;
    }
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const childPath = path ? `${path}.${key}` : key;
      if (FORBIDDEN_PAYLOAD_KEY_PATTERNS.some((pattern) => pattern.test(key))) found.push(childPath);
      walk(child, childPath, depth + 1);
    }
  };
  walk(payload, '', 0);
  return found;
}
