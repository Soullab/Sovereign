'use strict';
// CAE-01 · E3 B3 offline acceptance: the full falsifier suite against the real lib/.
// Run: node --test scripts/canonical-custody/test/

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { runSuite } = require('./suite.cjs');
const { FIXTURES } = require('./fixtures.cjs');

const LIB = path.resolve(__dirname, '..', 'lib');

test('every falsifier row and check holds against the real decision function', async () => {
  const results = await runSuite(LIB);
  const failed = results.filter((r) => !r.ok);
  const tally = results.reduce((t, r) => ((t[r.kind] = (t[r.kind] || 0) + 1), t), {});
  console.log(`suite: ${results.length - failed.length}/${results.length} hold · ${JSON.stringify(tally)}`);
  assert.deepStrictEqual(failed.map((r) => `${r.id}: ${r.detail}`), []);
});

test('CC-02 · D10-A and D10-B differ in exactly one mutable label and decide identically', () => {
  const D = require(path.join(LIB, 'decision.cjs'));
  const a = FIXTURES.find((f) => f.id === 'D10-A');
  const b = FIXTURES.find((f) => f.id === 'D10-B');
  const la = a.state.pr.labels;
  const lb = b.state.pr.labels;
  assert.deepStrictEqual(la.filter((x) => !lb.includes(x)), ['class-a']);
  assert.deepStrictEqual(lb.filter((x) => !la.includes(x)), []);
  const ra = D.decide(a.state, { phase: 'admit' });
  const rb = D.decide(b.state, { phase: 'admit' });
  assert.deepStrictEqual([ra.decision, ra.reason], [rb.decision, rb.reason]);
});

test('CC-03 · every enumerated REFUSAL and INSTRUMENT_ERROR reason is reached by a fixture', () => {
  const D = require(path.join(LIB, 'decision.cjs'));
  const reached = new Set(FIXTURES.map((f) => f.expect.reason));
  const orphans = [...D.REASONS.REFUSAL, ...D.REASONS.INSTRUMENT_ERROR, ...D.REASONS.PASS].filter((r) => !reached.has(r));
  assert.deepStrictEqual(orphans, []);
  const diag = new Set(FIXTURES.flatMap((f) => f.expect.diagnostics || []));
  assert.deepStrictEqual(D.REASONS.DIAGNOSTIC.filter((r) => !diag.has(r)), []);
});

test('CC-04 · every output maps to a conclusion; only PASS is green; diagnostics carry no decision', () => {
  const D = require(path.join(LIB, 'decision.cjs'));
  for (const decision of ['PASS', 'REFUSAL', 'INSTRUMENT_ERROR']) {
    assert.strictEqual(D.conclusionFor(decision), decision === 'PASS' ? 'success' : 'failure');
  }
  assert.strictEqual(D.conclusionFor('ANYTHING_ELSE'), 'failure');
  const all = [...D.REASONS.PASS, ...D.REASONS.REFUSAL, ...D.REASONS.INSTRUMENT_ERROR];
  assert.strictEqual(new Set(all).size, all.length, 'a reason belongs to exactly one decision');
  for (const d of D.REASONS.DIAGNOSTIC) assert.ok(!all.includes(d), `${d} is diagnostic only`);
  assert.ok(!all.includes('CLASS_LABEL_CONFLICT'), 'E2R1: CLASS_LABEL_CONFLICT is withdrawn');
});

test('CC-01 · states §C4 declares lawful are not refused (P22, P23)', () => {
  const D = require(path.join(LIB, 'decision.cjs'));
  for (const id of ['P22', 'P23']) {
    const f = FIXTURES.find((x) => x.id === id);
    assert.strictEqual(D.decide(f.state, { phase: 'admit' }).decision, 'PASS', id);
  }
});

// Before A7 this asserted NOT READY on the candidate-only base; that case is now held at the
// library level by RD1 against the frozen custodians.candidate-shipped.json.
test('#2574 review 4 · B5 pre-flight · A7: `custody.cjs readiness` reports READY on the activated base', () => {
  const { spawnSync } = require('child_process');
  const r = spawnSync(process.execPath, [path.resolve(__dirname, '..', 'custody.cjs'), 'readiness'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /readiness: READY\./);
});

test('#2574 review 2 · census rules: ruling 3 stays closed, priority server code proposed, docs unchanged', () => {
  const { categorize } = require(path.resolve(__dirname, '..', 'census.cjs'));
  const K = require(path.join(LIB, 'contract.cjs'));
  const c = K.parseContract(require('./fixtures.cjs').CONTRACT_TEXT);
  assert.strictEqual(categorize('app/api/auth/session/revoke/route.ts', c)[0], 'D');
  assert.strictEqual(categorize('lib/encounters/consentDecision.ts', c)[0], 'A');
  assert.strictEqual(categorize('app/api/sovereignty/delete-my-memory/route.ts', c)[0], 'A');
  assert.strictEqual(categorize('lib/maia/memoryAtomsLoader.ts', c)[0], 'D');
  assert.strictEqual(categorize('database/migrations/20260114000002_storage_consent.sql', c)[0], 'M');
  assert.strictEqual(categorize('tests/constitutional/sanctuary-s1-behavioral-proof.ts', c)[0], 'T');
  assert.strictEqual(categorize('docs/architecture/CONSENT_VOCABULARY_CONSOLIDATION.md', c)[0], 'X');
  assert.strictEqual(categorize('app/api/sovereign/manuscripts/[id]/ask/route.ts', c)[0], 'A');
  assert.strictEqual(categorize('app/api/caseload/[caseId]/memories/list/route.ts', c)[0], 'D');
});
