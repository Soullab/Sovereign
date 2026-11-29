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
test.after(() => rmSync(folder, { recursive: true, force: true }));

const sha = v => createHash('sha256').update(v).digest('hex');
const state = { memberRefDigest: sha('m'), epoch: 1, headDigest: sha('h') };
const code = e => String(e && e.message || e);
const refuses = (fn, re) => assert.throws(fn, e => re.test(code(e)), 'expected refusal ' + re);

// ---------------- G1: trust configuration lifetime / sequence / revocation
test('G1 control: an expired configuration is refused', () => {
  const f = createR20H1R2FixtureScratch(api);
  refuses(() => f.admitTrust(f.buildTrustRecord({ expiresAt: '2029-12-31T12:00:00.000Z' })), /TRUST_CONFIGURATION_INVALID/);
});
test('G1 witness: a 100-year configuration is admitted (no maximum lifetime)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const t = f.admitTrust(f.buildTrustRecord({ expiresAt: '2129-01-01T00:00:00.000Z' }));
  assert.ok(t, 'CONFIRMED G1: lifetime unbounded by the verifier');
});
test('G1 witness: two configurations with the same id but different keys are both admitted (no sequence / supersession)', () => {
  const a = createR20H1R2FixtureScratch(api), b = createR20H1R2FixtureScratch(api);
  assert.equal(a.trustRecord.configurationId, b.trustRecord.configurationId);
  assert.notEqual(a.rootSha256, b.rootSha256);
  assert.ok(a.trust && b.trust, 'CONFIRMED G1: no verifier state orders or supersedes configurations');
});
test('G1 witness: a completion still admits under the OLD configuration after a "rotated" one exists', () => {
  const old = createR20H1R2FixtureScratch(api);
  createR20H1R2FixtureScratch(api); // the rotated configuration, with new keys
  assert.ok(old.admitCompletionForState(state).admission, 'CONFIRMED G1: nothing revokes the old configuration before its expiresAt');
});
test('G1 witness (code-read restated): the admission API exposes no sequence/revocation parameter or export', () => {
  assert.ok(api.admitCabinR20TrustConfiguration.length <= 4);
  const names = Object.keys(api).filter(k => /revok|sequence|supersed|rotat/i.test(k));
  assert.deepEqual(names, [], 'no revocation/sequence export present in this module');
});

// ---------------- G2: key uniqueness across domains / root
const spki = pk => pk.export({ type: 'spki', format: 'der' });
const pem = pk => pk.export({ type: 'spki', format: 'pem' }).toString();
function adoptKeys(target, kp) {
  target.head = kp;
  target.headPem = pem(kp.publicKey);
  target.headSha256 = sha(spki(kp.publicKey));
}
test('G2 control: head key == pin key inside one domain is refused (KEY_COLLISION)', () => {
  const f = createR20H1R2FixtureScratch(api);
  const r = f.buildTrustRecord();
  r.domains[0].pinPublicKeyPem = r.domains[0].headPublicKeyPem;
  r.domains[0].pinPublicKeySha256 = r.domains[0].headPublicKeySha256;
  refuses(() => f.admitTrust(r), /TRUST_KEY_COLLISION/);
});
test('G2 witness: two "independent" domains sharing one head+pin keypair are admitted, and one key forges both', () => {
  const domains = ['cabin.offline.v1', 'soullab.connected.v1'];
  const f = createR20H1R2FixtureScratch(api, {
    domains,
    mutateKeys: ({ domainKeys }) => { domainKeys[domains[1]] = domainKeys[domains[0]]; },
  });
  const out = f.admitCompletionForState(state);
  assert.ok(out.admission, 'CONFIRMED G2: shared keys across domains admitted; completion built from a single key set verifies');
});
test('G2 witness: a domain head key equal to the installation ROOT key is admitted', () => {
  const f = createR20H1R2FixtureScratch(api, {
    mutateKeys: ({ domainKeys, rootKeys }) => {
      const d = domainKeys['soullab.connected.v1'];
      adoptKeys(d, rootKeys);
    },
  });
  assert.ok(f.admitCompletionForState(state).admission, 'CONFIRMED G2: root/domain key reuse not detected');
});
test('G2 note: local witness key is ECDSA P-256 and domain keys must be Ed25519, so a local==domain collision is impossible by type', () => {
  const f = createR20H1R2FixtureScratch(api);
  const r = f.buildTrustRecord();
  r.domains[0].headPublicKeyPem = r.local.publicKeyPem;
  r.domains[0].headPublicKeySha256 = r.local.publicKeySha256;
  refuses(() => f.admitTrust(r), /TRUST_CONFIGURATION_INVALID/); // REFINED: that sub-case of G2 is NOT a gap
});

// ---------------- G3: provider Object Lock evidence is a signed claim, nothing pinned
test('G3 control: tampered provider bodySha256 is refused', () => {
  const f = createR20H1R2FixtureScratch(api, {
    providerMutate: (p) => { p.bodySha256 = sha('not-the-head'); },
  });
  refuses(() => f.admitCompletionForState(state), /FEDERATED_COMPLETION_/);
});
test('G3 witness: arbitrary bucket/key/version identities and a far-future retainUntil are admitted', () => {
  const f = createR20H1R2FixtureScratch(api, {
    providerMutate: (p, domain) => {
      p.bucketNameSha256 = sha('attacker-chosen-bucket:' + domain);
      p.objectKeySha256 = sha('attacker-chosen-key');
      p.versionIdSha256 = sha('attacker-chosen-version');
    },
  });
  const a = f.admitCompletionForState(state);
  assert.ok(a.admission, 'CONFIRMED G3: provider identity is whatever the PIN signer says; no pinned expectation exists');
});
test('G3 witness: two different configurations accept two different provider identities for the same domain', () => {
  const x = createR20H1R2FixtureScratch(api, { providerMutate: p => { p.bucketNameSha256 = sha('bucket-X'); } });
  const y = createR20H1R2FixtureScratch(api, { providerMutate: p => { p.bucketNameSha256 = sha('bucket-Y'); } });
  assert.ok(x.admitCompletionForState(state).admission && y.admitCompletionForState(state).admission);
  assert.ok(!('expectedProviderBucketSha256' in x.trustRecord.domains[0]), 'config type has no provider-identity pin');
});

// ---------------- G4: currentness arguments the call sites do or do not pass
test('G4 control: a stale trustConfigurationDigest argument IS refused when supplied', () => {
  const f = createR20H1R2FixtureScratch(api);
  const { admission, expected } = f.admitLocalForState(state);
  refuses(() => api.assertCabinR20LocalRecallCurrent(admission, { ...expected, trustConfigurationDigest: sha('other-config') }), /LOCAL_RECALL_SCOPE_MISMATCH/);
});
test('G4 witness: omitting the argument (as the issuance call sites do) lets a token from a superseded configuration pass', () => {
  const old = createR20H1R2FixtureScratch(api);
  const rotated = createR20H1R2FixtureScratch(api);
  const { admission, expected } = old.admitLocalForState(state);
  assert.notEqual(admission.trustConfigurationDigest, rotated.trust.configurationDigest);
  api.assertCabinR20LocalRecallCurrent(admission, expected); // no digest args: passes
  refuses(() => api.assertCabinR20LocalRecallCurrent(admission, { ...expected, trustConfigurationDigest: rotated.trust.configurationDigest }), /SCOPE_MISMATCH/);
});
test('G4 REFINEMENT: the third call site passes releaseDigest, but taken from the same admission, so it cannot detect rotation', () => {
  const old = createR20H1R2FixtureScratch(api);
  createR20H1R2FixtureScratch(api);
  const { admission, expected } = old.admitLocalForState(state);
  api.assertCabinR20LocalRecallCurrent(admission, { ...expected, releaseDigest: admission.releaseDigest }); // self-consistent: passes
});
