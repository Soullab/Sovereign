import {
  FOUNDER_WITNESS_STEPS,
  WRITER_STUDIO_METRICS,
  WRITER_STUDIO_RELEASE_GATES,
  advanceRequirements,
  effectiveEvidenceStatus,
  matchRuntime,
  openHolds,
  overallState,
  validateEvidenceInput,
  type ReleaseFacts,
  type WriterStudioGateId,
} from '../releaseEvidence';

describe('Writer Studio stewardship evidence contract', () => {
  it('defines the complete G0-G10 release gate set exactly once', () => {
    expect(WRITER_STUDIO_RELEASE_GATES.map((gate) => gate.id)).toEqual(
      ['G0','G1','G2','G3','G4','G5','G6','G7','G8','G9','G10'],
    );
    expect(new Set(WRITER_STUDIO_RELEASE_GATES.map((gate) => gate.id)).size).toBe(11);
    expect(WRITER_STUDIO_RELEASE_GATES.every((gate) => gate.stopOnFail)).toBe(true);
  });

  it('keeps hard-red authorship/data-loss metrics explicit', () => {
    const hardRed = WRITER_STUDIO_METRICS.filter((metric) => metric.hardRed).map((metric) => metric.id);
    expect(hardRed).toEqual(['lost_writing_incidents', 'silent_mutation_incidents']);
  });

  it('makes the founder witness a first-falsifier ordinary-use walk', () => {
    expect(FOUNDER_WITNESS_STEPS.length).toBeGreaterThanOrEqual(10);
    expect(FOUNDER_WITNESS_STEPS.join(' ')).toContain('without developer tools');
    expect(FOUNDER_WITNESS_STEPS.join(' ')).toContain('first falsifier');
  });
});

// ── WS-EVIDENCE-HARDENING-01 ────────────────────────────────────────────────

const FULL = 'a04d7e86873b6bb7ddf46c8150030f80ac696b0e';
const IMAGE = 'sha256:a6e34eccfb0431b99188eeb9d3e3f3e7f806c7ec924b2683d42d7053e4e64f9a';
const ALL: WriterStudioGateId[] = ['G0','G1','G2','G3','G4','G5','G6','G7','G8','G9','G10'];
const allGreen = Object.fromEntries(ALL.map((g) => [g, 'green' as const]));

function facts(overrides: Partial<ReleaseFacts> = {}): ReleaseFacts {
  return {
    status: 'candidate',
    sourceSha: FULL,
    imageId: null,
    rollbackPlan: 'previous image sha256:940607d4…',
    gateStatus: {},
    founderWitnessStatus: null,
    metricStatus: {},
    runtimeMatch: 'UNBOUND',
    openHolds: [],
    ...overrides,
  };
}

describe('D1 — runtime identity binding', () => {
  it('matches the 9-char production stamp against the full source SHA, one direction only', () => {
    expect(matchRuntime('a04d7e868', FULL)).toBe('MATCH');
    expect(matchRuntime('A04D7E868', FULL)).toBe('MATCH');
    expect(matchRuntime('478b2aaec', FULL)).toBe('MISMATCH');
  });

  it('never claims a match it cannot establish', () => {
    expect(matchRuntime('a', FULL)).toBe('UNBOUND');
    expect(matchRuntime('a04d7e86', FULL)).toBe('UNBOUND'); // 8 chars
    expect(matchRuntime('unknown', FULL)).toBe('UNBOUND');
    expect(matchRuntime(undefined, FULL)).toBe('UNBOUND');
    expect(matchRuntime('a04d7e868', 'a04d7e868')).toBe('UNBOUND'); // release lacks full SHA
    expect(matchRuntime('a04d7e868', null)).toBe('UNBOUND');
  });
});

describe('D2 — advancement is enforced, not displayed', () => {
  it('always allows the safety direction', () => {
    expect(advanceRequirements(facts({ gateStatus: { G3: 'red' } }), 'held')).toEqual([]);
    expect(advanceRequirements(facts({ status: 'beta' }), 'rolled_back')).toEqual([]);
  });

  it('Q2: refuses commercial release from this ledger', () => {
    expect(advanceRequirements(facts({ status: 'beta' }), 'released')).toEqual(['commercial_readiness_evidence_undefined']);
  });

  it('refuses the founder witness until G0–G8 are green', () => {
    const unmet = advanceRequirements(facts({ gateStatus: { ...allGreen, G4: 'amber' } }), 'founder_witness');
    expect(unmet).toEqual(['gate_G4_not_green']);
    expect(advanceRequirements(facts({ gateStatus: allGreen }), 'founder_witness')).toEqual([]);
  });

  it('a red G9/G10 or a hard-red metric still stops the witness', () => {
    const base = { ...allGreen, G9: 'red' as const };
    expect(advanceRequirements(facts({ gateStatus: base }), 'founder_witness')).toContain('gate_G9_red');
    expect(
      advanceRequirements(facts({ gateStatus: allGreen, metricStatus: { lost_writing_incidents: 'red' } }), 'founder_witness'),
    ).toContain('metric_lost_writing_incidents_hard_red');
  });

  it('cannot skip from candidate straight to beta', () => {
    expect(advanceRequirements(facts({ gateStatus: allGreen }), 'beta')).toContain('no_transition_candidate_to_beta');
  });

  it('beta requires image, running match, all gates, green witness, ratified thresholds and no holds', () => {
    const unmet = advanceRequirements(facts({ status: 'founder_witness' }), 'beta');
    expect(unmet).toEqual(expect.arrayContaining([
      'image_id_unbound',
      'runtime_unbound',
      'gate_G0_not_green',
      'gate_G10_not_green',
      'founder_witness_not_green',
      'metric_thresholds_unratified',
    ]));
    // Everything satisfied except Q3: thresholds are still proposals, so beta stays closed.
    const ready = advanceRequirements(facts({
      status: 'founder_witness', imageId: IMAGE, runtimeMatch: 'MATCH', gateStatus: allGreen, founderWitnessStatus: 'green',
    }), 'beta');
    expect(ready).toEqual(['metric_thresholds_unratified']);
  });

  it('Q1: an open hold blocks advancement', () => {
    const ref = 'https://github.com/Soullab/Sovereign/issues/1938#issuecomment-1';
    expect(advanceRequirements(facts({ gateStatus: allGreen, openHolds: [ref] }), 'founder_witness')).toEqual([`open_hold:${ref}`]);
  });

  it('rolled_back is terminal', () => {
    expect(advanceRequirements(facts({ status: 'rolled_back' }), 'candidate')).toEqual(['rolled_back_is_terminal_create_a_new_release']);
  });
});

describe('Q1 — holds are evidence rows cleared only by a matching lift', () => {
  const ref = 'https://github.com/Soullab/Sovereign/issues/1800#issuecomment-9';
  it('opens and closes by reference, in time order', () => {
    expect(openHolds([
      { evidence_type: 'hold', evidence_ref: ref, recorded_at: '2026-11-30T10:00:00Z' },
    ])).toEqual([ref]);
    expect(openHolds([
      { evidence_type: 'hold_lifted', evidence_ref: ref, recorded_at: '2026-11-30T11:00:00Z' },
      { evidence_type: 'hold', evidence_ref: ref, recorded_at: '2026-11-30T10:00:00Z' },
    ])).toEqual([]);
    expect(openHolds([
      { evidence_type: 'hold', evidence_ref: ref, recorded_at: '2026-11-30T10:00:00Z' },
      { evidence_type: 'hold_lifted', evidence_ref: 'https://github.com/Soullab/Sovereign/issues/1#x', recorded_at: '2026-11-30T11:00:00Z' },
    ])).toEqual([ref]);
  });
});

describe('carried-forward evidence never counts as green', () => {
  it('downgrades green to amber', () => {
    expect(effectiveEvidenceStatus('carried_forward', 'green')).toBe('amber');
    expect(effectiveEvidenceStatus('ci_receipt', 'green')).toBe('green');
  });
});

describe('D5 — content-free evidence inputs', () => {
  it('accepts structural evidence', () => {
    expect(validateEvidenceInput({
      summary: 'Jest 40/40 PASS at a04d7e868',
      evidenceRef: 'https://github.com/Soullab/Sovereign/pull/2485',
      payload: { passed: 40, failed: 0, sha: 'a04d7e868', image: IMAGE, at: '2026-11-30T13:22:49Z', suite: 'release_evidence' },
    })).toEqual({ ok: true });
  });

  it('refuses long or multi-line text, nested payloads and prose values — naming the field, not the value', () => {
    expect(validateEvidenceInput({ summary: 'x'.repeat(281) })).toEqual({ ok: false, field: 'summary', reason: 'too_long' });
    expect(validateEvidenceInput({ notes: 'line one\nline two' })).toEqual({ ok: false, field: 'notes', reason: 'single_line_only' });
    expect(validateEvidenceInput({ payload: { nested: { a: 1 } } })).toEqual({ ok: false, field: 'payload.nested', reason: 'value_not_structural' });
    expect(validateEvidenceInput({ payload: { excerpt: 'The island had no roads' } })).toEqual({ ok: false, field: 'payload.excerpt', reason: 'value_not_structural' });
    expect(validateEvidenceInput({ payload: [1, 2] })).toEqual({ ok: false, field: 'payload', reason: 'must_be_flat_object' });
    expect(validateEvidenceInput({ evidenceRef: 'https://example.com/x' })).toEqual({ ok: false, field: 'evidenceRef', reason: 'not_an_allowed_reference' });
    expect(validateEvidenceInput({ evidenceRef: 'Soullab-Review-Packets/../../etc/passwd' })).toEqual({ ok: false, field: 'evidenceRef', reason: 'not_an_allowed_reference' });
  });
});

describe('D6 — overall verdict', () => {
  it('is UNBOUND with no release', () => {
    expect(overallState(null)).toEqual({ state: 'UNBOUND', unmet: ['no_release_record'] });
  });
  it('is HELD while a hold is open, whatever the gates say', () => {
    expect(overallState(facts({ gateStatus: allGreen, openHolds: ['https://github.com/Soullab/Sovereign/issues/1938'] })).state).toBe('HELD');
  });
  it('lists what stands between a candidate and its witness', () => {
    const v = overallState(facts({ gateStatus: { ...allGreen, G2: 'grey' } }));
    expect(v).toEqual({ state: 'NOT_READY', unmet: ['gate_G2_not_green'] });
    expect(overallState(facts({ gateStatus: allGreen })).state).toBe('READY_FOR_WITNESS');
  });
  it('Q3: unratified thresholds keep a witnessed release NOT_READY for beta', () => {
    const v = overallState(facts({
      status: 'founder_witness', imageId: IMAGE, runtimeMatch: 'MATCH', gateStatus: allGreen, founderWitnessStatus: 'green',
    }));
    expect(v).toEqual({ state: 'NOT_READY', unmet: ['metric_thresholds_unratified'] });
  });
  it('a beta release whose image is no longer running is not reported as in beta', () => {
    expect(overallState(facts({ status: 'beta', runtimeMatch: 'MISMATCH' })).state).toBe('NOT_READY');
  });
});
