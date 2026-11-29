// SCRATCH review witnesses for H1R2-G1..G4. Not part of the packet; never admitted.
// Each witness has a CONTROL that must still refuse, so a pass cannot come from a harness that accepts everything.
// Result words: CONFIRMED = the gap exists as described; NOT-CONFIRMED = the code refuses; REFINED = partly true.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { createR20H1R2FixtureScratch } from './scratch-fixture.mjs';

const root = resolve(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);
const { buildSync } = require(join(
  process.env.CABIN_TEST_NODE_MODULES || '/Users/soullab/MAIA-SOVEREIGN/node_modules', 'esbuild'));

const folder = mkdtempSync(join(tmpdir(), 'h1r2-scratch-'));
const entry = join(folder, 'entry.ts'), bundle = join(folder, 'entry.cjs');
writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'lib/cabin/r20HybridRelease.ts'))};
export * from ${JSON.stringify(join(root, 'lib/cabin/r20ExternalCurrentness.ts'))};`);
buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node22', outfile: bundle, logLevel: 'silent' });
const api = createRequire(import.meta.url)(bundle);
const sha = v => createHash('sha256').update(v).digest('hex');
const state = { memberRefDigest: sha('m'), epoch: 1, headDigest: sha('h') };
const T0 = new Date('2030-01-01T00:00:30Z');           // fixture "now"
const ISSUED = new Date('2029-12-31T23:59:30Z');         // fixture attestation issue time (60 s before T0)
const plus = (d, ms) => new Date(d.getTime() + ms);
const hasCode = (e, re) => re.test(String(e && e.message || e));

// ---------------- G5: completion token is a short-lived capability
test('G5 control: a local attestation older than maxAttestationAgeMs is refused for completion', () => {
  const f = createR20H1R2FixtureScratch(api);
  const max = f.trustRecord.local.maxAttestationAgeMs;
  const built = f.buildCompletionForState(state, { now: plus(ISSUED, max + 60_000) });
  assert.throws(() => api.admitCabinR20FederatedCompletion(built.evidence, f.trust, built.expected),
    e => hasCode(e, /EXPIRED|INVALID/), 'stale attestation must be refused');
});
test('G5 witness: completion token expiry never exceeds attestation issue + maxAttestationAgeMs', () => {
  const f = createR20H1R2FixtureScratch(api);
  const { admission } = f.admitCompletionForState(state);
  const max = f.trustRecord.local.maxAttestationAgeMs;
  const bound = ISSUED.getTime() + max;
  assert.ok(Date.parse(admission.expiresAt) <= bound, 'CONFIRMED G5: token lifetime is bounded by the local attestation window (max ' + max + ' ms)');
  assert.ok(max <= 300_000, 'config validator caps maxAttestationAgeMs at 300000');
});
test('G5 witness: after the window the same token is refused by the currentness check (not archival)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const { admission, expected } = f.admitCompletionForState(state);
  assert.doesNotThrow(() => api.assertCabinR20FederatedCompletionCurrent(admission, expected));
  assert.throws(() => api.assertCabinR20FederatedCompletionCurrent(admission, { ...expected, now: plus(T0, 10 * 60_000) }),
    e => hasCode(e, /EXPIRED/));
});

// ---------------- G6: caller-controlled clock
test('G6 control: omitted `now` uses the real clock, so 2030 fixture evidence is refused (future-dated)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const built = f.buildLocalForState(state);
  const { now: _drop, ...noNow } = built.expected;
  assert.throws(() => api.admitCabinR20LocalRecall(built.evidence, f.trust, noNow), e => hasCode(e, /EXPIRED|INVALID|TRUST/));
});
test('G6 witness: the same evidence is admitted at one `now` and refused at another — the verifier trusts the caller\'s clock', () => {
  const f = createR20H1R2FixtureScratch(api);
  const built = f.buildLocalForState(state);
  assert.ok(api.admitCabinR20LocalRecall(built.evidence, f.trust, { ...built.expected, now: T0 }));
  assert.throws(() => api.admitCabinR20LocalRecall(built.evidence, f.trust, { ...built.expected, now: plus(T0, 20 * 60_000) }), e => hasCode(e, /EXPIRED/));
  // stale evidence becomes admissible again by rewinding the caller-supplied clock
  assert.ok(api.admitCabinR20LocalRecall(built.evidence, f.trust, { ...built.expected, now: plus(T0, 1_000) }),
    'CONFIRMED G6: a caller that supplies `now` decides what is stale');
});
test('G6 call-site observation: neither the longitudinal path nor the desktop runtime passes `now:`', async () => {
  const { readFileSync } = await import('node:fs');
  for (const p of ['lib/cabin/maiaLongitudinal.ts', 'apps/cabin-desktop/runtime.ts'])
    assert.ok(!/\bnow:\s/.test(readFileSync(join(root, p), 'utf8')), p + ' passes no explicit `now:` (real clock in use)');
});

// ---------------- G7: canonicalization (previously outside the packet; now read from the parent copy)
test('G7 witness: attestation payload covers every enumerable field (extra fields are signed, not ignorable)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const a = f.buildLocalForState(state).evidence.localAttestation;
  const { signatureBase64: _s, ...unsigned } = a;
  const payload = api.cabinR20AttestationPayload(unsigned);
  assert.ok(payload.startsWith('{') && payload.includes('"headDigest"'));
  const injected = f.buildLocalForState(state).evidence;
  injected.localAttestation.extra = 'x';
  const built = f.buildLocalForState(state);
  built.evidence.localAttestation.extra = 'x';
  assert.throws(() => api.admitCabinR20LocalRecall(built.evidence, f.trust, built.expected),
    e => hasCode(e, /SIGNATURE|INVALID|WITNESS/), 'an unsigned extra field breaks the signature: fields are covered');
});
test('G7 witness: key order does not change the digest; string escaping differs for distinct values', () => {
  assert.equal(api.digestCabinR20Head({ a: 1, b: 2 }), api.digestCabinR20Head({ b: 2, a: 1 }));
  assert.notEqual(api.digestCabinR20Head({ a: '1,"b":2' }), api.digestCabinR20Head({ a: '1', b: 2 }));
});

// ---------------- G9: caller-supplied, never-consumed nonce
test('G9 control: wrong nonce is refused (WITNESS_REPLAY); a short nonce is refused', () => {
  const f = createR20H1R2FixtureScratch(api);
  const built = f.buildLocalForState(state);
  assert.throws(() => api.admitCabinR20LocalRecall(built.evidence, f.trust, { ...built.expected, challengeNonce: 'h1r2_other_challenge_0000000002' }), e => hasCode(e, /REPLAY|INVALID/));
  assert.throws(() => api.admitCabinR20LocalRecall(built.evidence, f.trust, { ...built.expected, challengeNonce: 'short' }), e => hasCode(e, /INVALID/));
});
test('G9 witness: the same attestation + same nonce admits repeatedly inside the window (no consumption)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const built = f.buildLocalForState(state);
  const a = api.admitCabinR20LocalRecall(built.evidence, f.trust, built.expected);
  const b = api.admitCabinR20LocalRecall(built.evidence, f.trust, built.expected);
  assert.ok(a && b && a !== b, 'CONFIRMED G9: two admissions, two tokens, one attestation');
  assert.equal(a.releaseDigest, b.releaseDigest);
});
test('G9 witness: a verifier-chosen constant nonce makes every recorded attestation reusable', () => {
  const f = createR20H1R2FixtureScratch(api);
  const built = f.buildLocalForState(state, { challengeNonce: 'CONSTANT_NONCE_0000000000001' });
  const t1 = api.admitCabinR20LocalRecall(built.evidence, f.trust, { ...built.expected, challengeNonce: 'CONSTANT_NONCE_0000000000001' });
  const t2 = api.admitCabinR20LocalRecall(built.evidence, f.trust, { ...built.expected, challengeNonce: 'CONSTANT_NONCE_0000000000001', now: plus(T0, 30_000) });
  assert.ok(t1 && t2, 'CONFIRMED G9: freshness depends entirely on the caller generating a unique nonce per request');
});

// ---------------- G8 lethal additions: behavioural tests for bindings the packet's 38 tests do not exercise
test('G8-L control: untampered completion admits', () => {
  const f = createR20H1R2FixtureScratch(api);
  assert.ok(f.admitCompletionForState(state).admission);
});
test('G8-L: a HEAD whose localAttestationSha256 differs, with HEAD and PIN consistently re-signed, is refused', () => {
  const f = createR20H1R2FixtureScratch(api);
  const built = f.buildCompletionForState(state);
  const r = built.evidence.receipts[0];
  r.head.record.localAttestationSha256 = sha('some other attestation');
  f.resignHead(r);
  const env = api.digestCabinR20Head(r.head);          // re-link the pin so ONLY the attestation binding can refuse
  r.pin.record.headEnvelopeSha256 = env;
  r.pin.record.providerObjectLock.bodySha256 = env;
  r.pin.record.providerEvidenceSha256 = api.digestCabinR20Head(r.pin.record.providerObjectLock);
  f.resignPin(r);
  assert.throws(() => api.admitCabinR20FederatedCompletion(built.evidence, f.trust, built.expected), e => hasCode(e, /SCOPE_MISMATCH/), 'must be refused by the attestation binding specifically');
});
test('G8-L: a PIN whose headEnvelopeSha256 differs (re-signed by the domain pin key) is refused', () => {
  const f = createR20H1R2FixtureScratch(api);
  const built = f.buildCompletionForState(state);
  const r = built.evidence.receipts[0];
  r.pin.record.headEnvelopeSha256 = sha('some other head envelope');
  f.resignPin(r);
  assert.throws(() => api.admitCabinR20FederatedCompletion(built.evidence, f.trust, built.expected), e => hasCode(e, /EXPIRED|SCOPE|CHAIN|INVALID/));
});
