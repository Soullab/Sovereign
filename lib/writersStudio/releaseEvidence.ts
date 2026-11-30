export type WriterStudioGateId =
  | 'G0' | 'G1' | 'G2' | 'G3' | 'G4' | 'G5'
  | 'G6' | 'G7' | 'G8' | 'G9' | 'G10';

export type StewardshipStatus = 'grey' | 'green' | 'amber' | 'red';

export const WRITER_STUDIO_RELEASE_GATES: ReadonlyArray<{
  id: WriterStudioGateId;
  title: string;
  question: string;
  stopOnFail: boolean;
}> = [
  { id: 'G0', title: 'Identity', question: 'Are admission, test and deploy bound to the same exact candidate?', stopOnFail: true },
  { id: 'G1', title: 'Integrity', question: 'Do build, typecheck and required tests pass?', stopOnFail: true },
  { id: 'G2', title: 'Data', question: 'Are schema requirements known, applied and reversible?', stopOnFail: true },
  { id: 'G3', title: 'Authorship', question: 'Can writer text change only through explicit writer authority?', stopOnFail: true },
  { id: 'G4', title: 'Continuity', question: 'Do Work, place and context survive supported transitions?', stopOnFail: true },
  { id: 'G5', title: 'Evidence', question: 'Are MAIA claims grounded at the right epistemic level?', stopOnFail: true },
  { id: 'G6', title: 'Recovery', question: 'Can failures recover without loss or false success?', stopOnFail: true },
  { id: 'G7', title: 'Experience', question: 'Can a writer complete the promised journey without developer help?', stopOnFail: true },
  { id: 'G8', title: 'Observability', question: 'Will structural failures be visible without reading writer content?', stopOnFail: true },
  { id: 'G9', title: 'Production', question: 'Is the exact tested artifact the artifact actually running?', stopOnFail: true },
  { id: 'G10', title: 'Return', question: 'Is rollback defined and sufficiently witnessed?', stopOnFail: true },
] as const;

/**
 * Thresholds are PROPOSED, not ratified (founder ruling Q3, 2026-11-30). While any threshold
 * is unratified, the overall state is capped at NOT_READY and `beta` cannot be reached.
 * Ratifying a threshold is a founder act recorded by changing `ratified` in reviewed source.
 */
export const WRITER_STUDIO_METRICS = [
  { id: 'meaningful_continuation_rate', label: 'Meaningful Continuation', format: 'percent', hardRed: false, threshold: { comparator: '>=', value: 95, ratified: false } },
  { id: 'lost_writing_incidents', label: 'Lost Writing', format: 'count', hardRed: true, threshold: { comparator: '==', value: 0, ratified: false } },
  { id: 'silent_mutation_incidents', label: 'Silent Mutation', format: 'count', hardRed: true, threshold: { comparator: '==', value: 0, ratified: false } },
  { id: 'return_fidelity', label: 'Return Fidelity', format: 'percent', hardRed: false, threshold: { comparator: '==', value: 100, ratified: false } },
  { id: 'selection_action_reliability', label: 'Passage Action Reliability', format: 'percent', hardRed: false, threshold: { comparator: '>=', value: 99, ratified: false } },
  { id: 'undo_reliability', label: 'Undo Reliability', format: 'percent', hardRed: false, threshold: { comparator: '==', value: 100, ratified: false } },
  { id: 'evidence_traceability', label: 'Evidence Traceability', format: 'percent', hardRed: false, threshold: { comparator: '==', value: 100, ratified: false } },
  { id: 'dead_end_count', label: 'Dead Ends', format: 'count', hardRed: false, threshold: { comparator: '==', value: 0, ratified: false } },
] as const;

export const FOUNDER_WITNESS_STEPS = [
  'Open the exact production URL and confirm runtime SHA.',
  'Enter the intended Work from Writer’s Studio Home.',
  'Write new prose and witness save state without developer tools.',
  'Select one passage and open the contextual passage action.',
  'Discuss the passage with MAIA without changing manuscript text.',
  'Request a revision; compare proposal against the original.',
  'Read the proposal in context, then Apply explicitly.',
  'Undo and verify the original passage returns exactly.',
  'Move Write → Develop → evidence → Write and verify identity/place continuity.',
  'Leave the Studio, return through the ordinary member door, and verify meaningful return.',
  'Trigger one bounded recoverable failure or stale-address case and verify honest recovery.',
  'Record PASS / FRICTION / FAIL plus the first falsifier encountered.',
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// WS-EVIDENCE-HARDENING-01 — pure rules shared by the evidence API and its tests.
// The server is the only place these are evaluated; the page renders the result.
// ─────────────────────────────────────────────────────────────────────────────

export const RELEASE_STATUSES = [
  'draft', 'candidate', 'founder_witness', 'beta', 'released', 'held', 'rolled_back',
] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

/** Evidence types with defined meaning. Other types are allowed and treated as gate evidence. */
export const HOLD_EVIDENCE_TYPE = 'hold';
export const HOLD_LIFTED_EVIDENCE_TYPE = 'hold_lifted';
export const FOUNDER_WITNESS_EVIDENCE_TYPE = 'founder_witness';
export const CARRIED_FORWARD_EVIDENCE_TYPE = 'carried_forward';

/** The deploy lane stamps images with a 9-char short SHA (witnessed 2026-11-30: `a04d7e868`). */
export const MIN_RUNTIME_SHA_LENGTH = 9;

const FULL_SHA = /^[0-9a-f]{40}$/;
const IMAGE_ID = /^sha256:[0-9a-f]{64}$/;
const HEX_SHA = /^[0-9a-f]{7,40}$/;

export function isFullSha(value: unknown): value is string {
  return typeof value === 'string' && FULL_SHA.test(value);
}
export function isImageId(value: unknown): value is string {
  return typeof value === 'string' && IMAGE_ID.test(value);
}
export function isHexSha(value: unknown): value is string {
  return typeof value === 'string' && HEX_SHA.test(value);
}

export type RuntimeMatch = 'MATCH' | 'MISMATCH' | 'UNBOUND';

/**
 * D1 — one-directional match. The runtime's (short) SHA must be a prefix of the release's
 * full source SHA, and must be at least MIN_RUNTIME_SHA_LENGTH hex chars. Anything that
 * cannot be bound (`unknown`, too short, non-hex, release without a full SHA) is UNBOUND,
 * never a false MATCH and never a false MISMATCH.
 */
export function matchRuntime(runtimeSha: string | null | undefined, sourceSha: string | null | undefined): RuntimeMatch {
  const runtime = String(runtimeSha ?? '').trim().toLowerCase();
  if (runtime.length < MIN_RUNTIME_SHA_LENGTH || !isHexSha(runtime)) return 'UNBOUND';
  if (!isFullSha(sourceSha)) return 'UNBOUND';
  return sourceSha.startsWith(runtime) ? 'MATCH' : 'MISMATCH';
}

// ── D5: content-free evidence inputs ────────────────────────────────────────

export const EVIDENCE_TEXT_MAX = 280;
export const EVIDENCE_PAYLOAD_MAX_KEYS = 32;
const PAYLOAD_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const ENUM_TOKEN = /^[a-z0-9_.:-]{1,64}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const ALLOWED_REF = /^(https:\/\/github\.com\/(Soullab|SoullabTech)\/[A-Za-z0-9._\/#?=&-]{1,300}|(\/Users\/soullab\/Soullab-Review-Packets|Soullab-Review-Packets)\/[A-Za-z0-9._\/ -]{1,300})$/;

export function isAllowedEvidenceRef(value: unknown): boolean {
  return typeof value === 'string' && ALLOWED_REF.test(value) && !value.includes('..');
}

function isAllowedPayloadValue(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (typeof value !== 'string') return false;
  return (
    ENUM_TOKEN.test(value) ||
    ISO_DATE.test(value) ||
    isImageId(value) ||
    isHexSha(value) ||
    /^sha256:[0-9a-f]{64}$/.test(value) ||
    isAllowedEvidenceRef(value)
  );
}

export type InputCheck = { ok: true } | { ok: false; field: string; reason: string };

/**
 * D5 — structural guard. It cannot prove that no prose enters the ledger; it makes accidental
 * pasting of manuscript, prompt or MAIA-response text structurally hard and visibly refused.
 * Refusals name the field, never echo the value.
 */
export function validateEvidenceInput(input: {
  summary?: unknown;
  notes?: unknown;
  payload?: unknown;
  evidenceRef?: unknown;
}): InputCheck {
  for (const field of ['summary', 'notes'] as const) {
    const value = input[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') return { ok: false, field, reason: 'must_be_text' };
    if (value.length > EVIDENCE_TEXT_MAX) return { ok: false, field, reason: 'too_long' };
    if (/[\r\n]/.test(value)) return { ok: false, field, reason: 'single_line_only' };
  }
  if (input.evidenceRef !== undefined && input.evidenceRef !== null && !isAllowedEvidenceRef(input.evidenceRef)) {
    return { ok: false, field: 'evidenceRef', reason: 'not_an_allowed_reference' };
  }
  const payload = input.payload;
  if (payload !== undefined && payload !== null) {
    if (typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, field: 'payload', reason: 'must_be_flat_object' };
    }
    const entries = Object.entries(payload as Record<string, unknown>);
    if (entries.length > EVIDENCE_PAYLOAD_MAX_KEYS) return { ok: false, field: 'payload', reason: 'too_many_keys' };
    for (const [key, value] of entries) {
      if (!PAYLOAD_KEY.test(key)) return { ok: false, field: 'payload', reason: 'invalid_key' };
      if (!isAllowedPayloadValue(value)) return { ok: false, field: `payload.${key}`, reason: 'value_not_structural' };
    }
  }
  return { ok: true };
}

/** Evidence reused from another release is never green (design D2). */
export function effectiveEvidenceStatus(evidenceType: string, requested: StewardshipStatus): StewardshipStatus {
  if (evidenceType === CARRIED_FORWARD_EVIDENCE_TYPE && requested === 'green') return 'amber';
  return requested;
}

// ── Q1: holds are evidence rows referencing their GitHub authority ──────────

export function openHolds(rows: ReadonlyArray<{ evidence_type: string; evidence_ref: string | null; recorded_at: string }>): string[] {
  const open = new Set<string>();
  const ordered = [...rows].sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at));
  for (const row of ordered) {
    if (!row.evidence_ref) continue;
    if (row.evidence_type === HOLD_EVIDENCE_TYPE) open.add(row.evidence_ref);
    if (row.evidence_type === HOLD_LIFTED_EVIDENCE_TYPE) open.delete(row.evidence_ref);
  }
  return [...open];
}

// ── D2 / D6: advancement rules and the overall state ────────────────────────

export type ReleaseFacts = {
  status: string;
  sourceSha: string | null;
  imageId: string | null;
  rollbackPlan: string | null;
  /** Latest non-hold evidence status per gate, for THIS release only. */
  gateStatus: Partial<Record<WriterStudioGateId, StewardshipStatus>>;
  founderWitnessStatus: StewardshipStatus | null;
  /** Latest snapshot status per metric, for THIS release only. */
  metricStatus: Partial<Record<string, StewardshipStatus>>;
  runtimeMatch: RuntimeMatch;
  openHolds: string[];
};

const GATES_BEFORE_WITNESS: WriterStudioGateId[] = ['G0','G1','G2','G3','G4','G5','G6','G7','G8'];
const ALL_GATES = WRITER_STUDIO_RELEASE_GATES.map((gate) => gate.id);

function gatesNotGreen(facts: ReleaseFacts, gates: readonly WriterStudioGateId[]): string[] {
  return gates.filter((id) => facts.gateStatus[id] !== 'green').map((id) => `gate_${id}_not_green`);
}
function redGates(facts: ReleaseFacts): string[] {
  return ALL_GATES.filter((id) => facts.gateStatus[id] === 'red').map((id) => `gate_${id}_red`);
}
function hardRedMetrics(facts: ReleaseFacts): string[] {
  return WRITER_STUDIO_METRICS
    .filter((metric) => metric.hardRed && facts.metricStatus[metric.id] === 'red')
    .map((metric) => `metric_${metric.id}_hard_red`);
}
function unratifiedThresholds(): string[] {
  return WRITER_STUDIO_METRICS.some((metric) => !metric.threshold.ratified)
    ? ['metric_thresholds_unratified']
    : [];
}
function holdsUnmet(facts: ReleaseFacts): string[] {
  return facts.openHolds.map((ref) => `open_hold:${ref}`);
}

/** Every requirement for `to`, evaluated against one release's own evidence. Empty = allowed. */
export function advanceRequirements(facts: ReleaseFacts, to: ReleaseStatus): string[] {
  const from = facts.status;
  if (to === 'held' || to === 'rolled_back') return []; // the safety direction is never blocked
  if (from === to) return [`already_${to}`];
  if (from === 'rolled_back') return ['rolled_back_is_terminal_create_a_new_release'];

  switch (to) {
    case 'released':
      // Q2 — commercial release is not reachable from this ledger until its evidence type exists.
      return ['commercial_readiness_evidence_undefined'];
    case 'draft':
      return from === 'candidate' ? [] : [`no_transition_${from}_to_draft`];
    case 'candidate': {
      const unmet: string[] = [];
      if (!['draft', 'held'].includes(from)) unmet.push(`no_transition_${from}_to_candidate`);
      if (!isFullSha(facts.sourceSha)) unmet.push('source_sha_not_full');
      if (!facts.rollbackPlan || !facts.rollbackPlan.trim()) unmet.push('rollback_plan_missing');
      return unmet;
    }
    case 'founder_witness': {
      const unmet: string[] = [];
      if (from !== 'candidate') unmet.push(`no_transition_${from}_to_founder_witness`);
      if (!isFullSha(facts.sourceSha)) unmet.push('source_sha_not_full');
      unmet.push(...gatesNotGreen(facts, GATES_BEFORE_WITNESS));
      // G9/G10 are not required before the witness, but a red one still stops it.
      unmet.push(...redGates(facts).filter((u) => u === 'gate_G9_red' || u === 'gate_G10_red'));
      unmet.push(...hardRedMetrics(facts));
      unmet.push(...holdsUnmet(facts));
      return unmet;
    }
    case 'beta': {
      const unmet: string[] = [];
      if (from !== 'founder_witness') unmet.push(`no_transition_${from}_to_beta`);
      if (!isFullSha(facts.sourceSha)) unmet.push('source_sha_not_full');
      if (!isImageId(facts.imageId)) unmet.push('image_id_unbound');
      if (facts.runtimeMatch !== 'MATCH') unmet.push(`runtime_${facts.runtimeMatch.toLowerCase()}`);
      unmet.push(...gatesNotGreen(facts, ALL_GATES));
      if (facts.founderWitnessStatus !== 'green') unmet.push('founder_witness_not_green');
      unmet.push(...hardRedMetrics(facts));
      unmet.push(...unratifiedThresholds());
      unmet.push(...holdsUnmet(facts));
      return unmet;
    }
    default:
      return [`unsupported_status_${String(to)}`];
  }
}

export type OverallState = 'UNBOUND' | 'HELD' | 'NOT_READY' | 'READY_FOR_WITNESS' | 'READY_FOR_BETA' | 'IN_BETA';

/**
 * D6 — the single overall verdict, computed on the server from the same rules that gate
 * advancement. `unmet` lists what stands between this release and its next step.
 */
export function overallState(facts: ReleaseFacts | null): { state: OverallState; unmet: string[] } {
  if (!facts) return { state: 'UNBOUND', unmet: ['no_release_record'] };
  if (facts.status === 'held' || facts.status === 'rolled_back') {
    return { state: 'HELD', unmet: [`release_${facts.status}`, ...holdsUnmet(facts)] };
  }
  if (facts.openHolds.length) return { state: 'HELD', unmet: holdsUnmet(facts) };
  if (facts.status === 'beta') {
    const drift = facts.runtimeMatch === 'MATCH' ? [] : [`runtime_${facts.runtimeMatch.toLowerCase()}`];
    return { state: drift.length ? 'NOT_READY' : 'IN_BETA', unmet: [...drift, ...hardRedMetrics(facts)] };
  }
  if (facts.status === 'founder_witness') {
    const unmet = advanceRequirements(facts, 'beta');
    return { state: unmet.length ? 'NOT_READY' : 'READY_FOR_BETA', unmet };
  }
  if (!isFullSha(facts.sourceSha)) return { state: 'UNBOUND', unmet: ['source_sha_not_full'] };
  if (facts.status === 'draft') {
    return { state: 'NOT_READY', unmet: ['release_is_draft', ...advanceRequirements(facts, 'candidate')] };
  }
  const unmet = advanceRequirements(facts, 'founder_witness');
  return { state: unmet.length ? 'NOT_READY' : 'READY_FOR_WITNESS', unmet };
}
