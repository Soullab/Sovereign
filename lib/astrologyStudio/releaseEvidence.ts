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

// ---------------------------------------------------------------------------
// ASTRO-METRICS-PRIVACY-01 (contract §6)
// ---------------------------------------------------------------------------

/**
 * Stewardship evidence is structural only. This guard refuses accidental capture
 * of member or chart content at write time. It checks JSON keys, string values
 * (in JSON and in free-text fields) and nesting depth. It cannot prove that a
 * founder-authored sentence carries no personal data; the rule itself still binds.
 */
const FORBIDDEN_KEY_PATTERNS: ReadonlyArray<RegExp> = [
  /birth|born|^b_?day$/i,
  /^(dob|tob|pob)(_|$)/i,
  /latitude|longitude|^(lat|lng|lon)$|coordinates?/i,
  /place_?of|^(address|city|location)$/i,
  /email|phone/i,
  /chart_?id|member_?id|user_?id|person|partner|client_?name|^name$/i,
  /placements?$|ascendant|natal_?(chart|data|positions?)$/i,
  /^prompt$|prompt_?(text|body)|response_?(text|body)|conversation|transcript|reading_?text/i,
  /^interpretation$|interpretation_?(text|body)/i,
  /reflection|keep_?(text|content|body)|journal/i,
  /^(text|content|body|message_?text)$/i,
];

const FORBIDDEN_VALUE_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'email', pattern: /[^\s@]+@[^\s@]+\.[a-z]{2,}/i },
  { label: 'coordinates', pattern: /-?\d{1,3}\.\d{3,}\s*[,;/ ]\s*-?\d{1,3}\.\d{3,}/ },
  { label: 'birth reference', pattern: /\bborn\b|\bdate of birth\b|\bbirth ?(date|time|place|data)\s*[:=]/i },
];

export const MAX_TEXT_LENGTH = 2000;
export const MAX_JSON_DEPTH = 6;

/** Returns human-readable reasons for refusal; empty when the value is structural. */
export function findForbiddenContent(value: unknown, path = '', depth = 0): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === 'string') {
    const hit = FORBIDDEN_VALUE_PATTERNS.find(({ pattern }) => pattern.test(value));
    return hit ? [`${path || '(value)'}: ${hit.label}`] : [];
  }
  if (typeof value !== 'object') return [];
  if (depth >= MAX_JSON_DEPTH) return [`${path || '(value)'}: nested too deep`];
  const found: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((item, index) => found.push(...findForbiddenContent(item, `${path}[${index}]`, depth + 1)));
    return found;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const childPath = path ? `${path}.${key}` : key;
    if (FORBIDDEN_KEY_PATTERNS.some((pattern) => pattern.test(key))) found.push(`${childPath}: forbidden key`);
    found.push(...findForbiddenContent(child, childPath, depth + 1));
  }
  return found;
}

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------

/** A short or unknown SHA never counts as a match (G9). */
export function shaMatches(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = String(a ?? '').trim().toLowerCase();
  const y = String(b ?? '').trim().toLowerCase();
  if (x === 'unknown' || y === 'unknown' || x.length < 7 || y.length < 7) return false;
  return x.startsWith(y) || y.startsWith(x);
}

// ---------------------------------------------------------------------------
// Metrics (contract §4, §5)
// ---------------------------------------------------------------------------

export type MetricEvidence = {
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  sampleCount: number;
};

/** Returns an error code when the numbers cannot be a real measurement, else null. */
export function validateMetricEvidence(metricId: string, e: MetricEvidence): string | null {
  const definition = ASTROLOGY_STUDIO_METRICS.find((metric) => metric.id === metricId);
  if (!definition) return 'unknown_metric';
  const isCount = (n: number | null) => n === null || (Number.isInteger(n) && n >= 0);
  if (!isCount(e.sampleCount)) return 'invalid_sample_count';
  if (!isCount(e.numerator) || !isCount(e.denominator)) return 'invalid_numerator_or_denominator';
  if ((e.numerator === null) !== (e.denominator === null)) return 'numerator_and_denominator_go_together';
  if (e.numerator !== null && e.denominator !== null) {
    if (e.denominator === 0) return 'denominator_must_be_positive';
    if (e.numerator > e.denominator) return 'numerator_exceeds_denominator';
  }
  if (definition.format === 'count' && !isCount(e.value)) return 'count_must_be_non_negative_integer';
  if (definition.format === 'percent' && e.value !== null && !(e.value >= 0 && e.value <= 100)) {
    return 'percent_must_be_0_to_100';
  }
  return null;
}

/** Percent metrics derive their value from numerator / denominator when both exist. */
export function normalizeMetricEvidence(metricId: string, e: MetricEvidence): MetricEvidence {
  const definition = ASTROLOGY_STUDIO_METRICS.find((metric) => metric.id === metricId);
  if (definition?.format === 'percent' && e.numerator !== null && e.denominator) {
    return { ...e, value: (e.numerator / e.denominator) * 100 };
  }
  return e;
}

/**
 * Contract §4 hard-red rules and "grey never means pass".
 * A recorded status can never be better than the evidence supports:
 *  - hard-red count: value > 0 is RED; a missing value cannot be better than GREY;
 *  - hard-red percent: numerator below denominator is RED; missing numerator or
 *    denominator cannot be better than GREY;
 *  - GREEN with no sample is GREY.
 */
export function enforceMetricStatus(
  metricId: string,
  requested: StewardshipStatus,
  e: MetricEvidence,
): StewardshipStatus {
  const definition = ASTROLOGY_STUDIO_METRICS.find((metric) => metric.id === metricId);
  if (!definition) return 'grey';
  if (definition.hardRed) {
    if (definition.format === 'count') {
      if (e.value !== null && e.value > 0) return 'red';
      if (e.value === null) return requested === 'red' ? 'red' : 'grey';
    } else {
      if (e.numerator !== null && e.denominator !== null && e.numerator < e.denominator) return 'red';
      if (e.numerator === null || e.denominator === null) return requested === 'red' ? 'red' : 'grey';
    }
  }
  if (requested === 'green' && !(e.sampleCount > 0)) return 'grey';
  return requested;
}

/** Contract §5: a snapshot older than its own window is stale and shows grey. */
export function isSnapshotStale(
  windowStart: string | Date | null,
  windowEnd: string | Date | null,
  now: Date = new Date(),
): boolean {
  if (!windowStart || !windowEnd) return false;
  const start = new Date(windowStart).getTime();
  const end = new Date(windowEnd).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return true;
  return now.getTime() - end > end - start;
}

// ---------------------------------------------------------------------------
// Gate evidence (contract §2, §3, §9)
// ---------------------------------------------------------------------------

/**
 * Returns an error code when a GREEN gate claim is not bound to evidence, else null.
 *  - GREEN needs an evidence reference and the release's candidate SHA in the payload.
 *  - G9 GREEN needs the running artifact to match the candidate at recording time.
 *  - A RED is cleared only by a GREEN that names the RED evidence row it resolves.
 */
export function greenGateRefusal(input: {
  gateId: AstrologyStudioGateId;
  evidenceRef: string | null;
  payloadCandidateSha: string | null;
  releaseCandidateSha: string;
  runtimeMatchesCandidate: boolean;
  latest: { id: string; status: StewardshipStatus } | null;
  resolvesEvidenceId: string | null;
}): string | null {
  if (!input.evidenceRef) return 'green_requires_evidence_ref';
  if (!shaMatches(input.payloadCandidateSha, input.releaseCandidateSha)) return 'green_requires_matching_candidate_sha';
  if (input.gateId === 'G9' && !input.runtimeMatchesCandidate) return 'g9_green_requires_runtime_match';
  if (input.latest?.status === 'red' && input.resolvesEvidenceId !== input.latest.id) return 'green_must_resolve_prior_red';
  return null;
}

// ---------------------------------------------------------------------------
// Release status and overall verdict (contract §9)
// ---------------------------------------------------------------------------

type VerdictInputs = {
  runtimeMatchesCandidate: boolean;
  witnessStatus: StewardshipStatus;
  gateStatuses: StewardshipStatus[];
  metricStatuses: StewardshipStatus[];
};

/** Returns an error code when a release may not move to the requested status, else null. */
export function releaseAdvanceRefusal(target: string, v: VerdictInputs): string | null {
  if (target !== 'beta' && target !== 'released') return null;
  if (!v.runtimeMatchesCandidate) return 'runtime_does_not_match_candidate';
  if (v.witnessStatus !== 'green') return 'founder_witness_not_green';
  if (v.gateStatuses.includes('red') || v.metricStatuses.includes('red')) return 'red_gate_or_metric';
  if (target === 'released' && !v.gateStatuses.every((status) => status === 'green')) return 'all_gates_must_be_green';
  return null;
}

/** Releases that claim to be what production is running. */
const RUNNING_CLAIM_STATUSES = new Set(['founder_witness', 'beta', 'released']);

/**
 * Overall verdict. GREEN only when the runtime matches, the witness is GREEN, and
 * every gate and every hard-red metric is GREEN. A release that claims to be
 * running (founder_witness / beta / released) while the runtime does not match is RED.
 */
export function deriveOverall(
  v: VerdictInputs & { hardRedMetricStatuses: StewardshipStatus[]; releaseStatus: string | null },
): StewardshipStatus {
  if (!v.releaseStatus) return 'grey';
  if (!v.runtimeMatchesCandidate && RUNNING_CLAIM_STATUSES.has(v.releaseStatus)) return 'red';
  const all = [...v.gateStatuses, ...v.metricStatuses, v.witnessStatus];
  if (all.includes('red')) return 'red';
  if (all.includes('amber')) return 'amber';
  const green = v.runtimeMatchesCandidate
    && v.witnessStatus === 'green'
    && v.gateStatuses.every((s) => s === 'green')
    && v.hardRedMetricStatuses.every((s) => s === 'green');
  return green ? 'green' : 'grey';
}
