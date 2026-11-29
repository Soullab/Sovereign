// SCRATCH G1 prototype witnesses (sequence / supersession / revocation). Not admitted. Each has a control.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { createR20H1R2FixtureScratch } from './scratch-fixture.mjs';

const root = resolve(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);
const { buildSync } = require(join(process.env.CABIN_TEST_NODE_MODULES || '/Users/soullab/MAIA-SOVEREIGN/node_modules', 'esbuild'));
const folder = mkdtempSync(join(tmpdir(), 'g1-scratch-'));
const entry = join(folder, 'entry.ts'), bundle = join(folder, 'entry.cjs');
writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'lib/cabin/r20HybridRelease.ts'))};
export * from ${JSON.stringify(join(root, 'lib/cabin/r20ExternalCurrentness.ts'))};`);
buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node22', outfile: bundle, logLevel: 'silent' });
const api = require(bundle);
test.after(() => rmSync(folder, { recursive: true, force: true }));

const NOW = new Date('2030-01-01T00:00:30Z');
const code = e => String(e && e.message || e);
const refuses = (fn, re) => assert.throws(fn, e => re.test(code(e)), 'expected ' + re);
const admit = (f, record, verifier) =>
  api.admitCabinR20TrustConfiguration(f.signTrustRecord(record), f.rootPem, f.rootSha256, NOW, verifier);

test('S1 control: no verifier state -> behaviour unchanged (record without sequence admitted)', () => {
  const f = createR20H1R2FixtureScratch(api);
  assert.ok(admit(f, f.buildTrustRecord()));
});
test('S2: with verifier state, a record with no sequence is refused', () => {
  const f = createR20H1R2FixtureScratch(api);
  refuses(() => admit(f, f.buildTrustRecord(), { minimumSequence: 1 }), /TRUST_CONFIGURATION_INVALID/);
});
test('S3: sequence at the floor admitted; below the floor refused as SUPERSEDED', () => {
  const f = createR20H1R2FixtureScratch(api);
  assert.equal(admit(f, f.buildTrustRecord({ sequence: 5 }), { minimumSequence: 5 }).sequence, 5);
  refuses(() => admit(f, f.buildTrustRecord({ sequence: 4 }), { minimumSequence: 5 }), /SUPERSEDED/);
});
test('S4 rotation: after the floor rises, the OLD admitted token fails currentness; the NEW one passes (control)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const old = admit(f, f.buildTrustRecord({ sequence: 5 }), { minimumSequence: 5 });
  const next = admit(f, f.buildTrustRecord({ sequence: 6 }), { minimumSequence: 5 });
  assert.doesNotThrow(() => api.assertCabinR20TrustConfigurationCurrent(old, { minimumSequence: 5 }, NOW));
  refuses(() => api.assertCabinR20TrustConfigurationCurrent(old, { minimumSequence: 6 }, NOW), /SUPERSEDED/);
  assert.doesNotThrow(() => api.assertCabinR20TrustConfigurationCurrent(next, { minimumSequence: 6 }, NOW));
});
test('S5 revocation: a revoked digest is refused at admission and fails currentness after admission; an unrelated digest is not (control)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const rec = f.buildTrustRecord({ sequence: 7 });
  const tok = admit(f, rec, { minimumSequence: 1 });
  const unrelated = 'a'.repeat(64);
  assert.ok(admit(f, rec, { minimumSequence: 1, revokedConfigurationDigests: [unrelated] }));
  refuses(() => admit(f, rec, { minimumSequence: 1, revokedConfigurationDigests: [tok.configurationDigest] }), /REVOKED/);
  refuses(() => api.assertCabinR20TrustConfigurationCurrent(tok, { minimumSequence: 1, revokedConfigurationDigests: [tok.configurationDigest] }, NOW), /REVOKED/);
});
test('S6 control: sequence is covered by the root signature (tampering after signing is refused)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const env = f.signTrustRecord(f.buildTrustRecord({ sequence: 2 }));
  env.record = { ...env.record, sequence: 99 };
  refuses(() => api.admitCabinR20TrustConfiguration(env, f.rootPem, f.rootSha256, NOW, { minimumSequence: 1 }), /SIGNATURE_INVALID/);
});
test('S7 fork: two different records at the same sequence are both admitted by a bare floor (LIMIT), refused once the accepted digest is pinned', () => {
  const a = createR20H1R2FixtureScratch(api), b = createR20H1R2FixtureScratch(api);   // different keys, same configurationId
  const ta = admit(a, a.buildTrustRecord({ sequence: 3 }), { minimumSequence: 3 });
  const bBare = admit(b, b.buildTrustRecord({ sequence: 3 }), { minimumSequence: 3 });
  assert.ok(ta && bBare, 'bare floor cannot distinguish forks at one sequence');
  // pinning needs the SAME root to sign both; use one fixture, two content variants
  const f = createR20H1R2FixtureScratch(api);
  const r1 = f.buildTrustRecord({ sequence: 3 });
  const r2 = f.buildTrustRecord({ sequence: 3, expiresAt: '2030-06-01T00:00:00.000Z' });
  const pinned = admit(f, r1, { minimumSequence: 3 }).configurationDigest;
  assert.ok(admit(f, r1, { minimumSequence: 3, acceptedDigestAtMinimum: pinned }));
  refuses(() => admit(f, r2, { minimumSequence: 3, acceptedDigestAtMinimum: pinned }), /SUPERSEDED/);
});
test('S8 limit: verifier state is plain input — a caller that supplies a lowered floor re-admits the old configuration', () => {
  const f = createR20H1R2FixtureScratch(api);
  const old = f.buildTrustRecord({ sequence: 5 });
  refuses(() => admit(f, old, { minimumSequence: 6 }), /SUPERSEDED/);
  assert.ok(admit(f, old, { minimumSequence: 0 }), 'LIMIT: protection depends on where the floor is stored and who can lower it');
});
test('S9 call-site observation: currentness checks for recall/completion do not consult verifier state (G4 interplay)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const state = { memberRefDigest: 'a'.repeat(64), epoch: 1, headDigest: 'b'.repeat(64) };
  const { admission, expected } = f.admitCompletionForState(state);
  assert.doesNotThrow(() => api.assertCabinR20FederatedCompletionCurrent(admission, expected),
    'LIMIT: revoking the configuration does not invalidate an already-minted completion token until its own expiry');
});
