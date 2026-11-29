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
const { buildSync } = require('/Users/soullab/MAIA-SOVEREIGN/node_modules/esbuild');
const folder = mkdtempSync(join(tmpdir(), 'g3-'));
writeFileSync(join(folder,'e.ts'), `export * from ${JSON.stringify(join(root,'lib/cabin/r20HybridRelease.ts'))};export * from ${JSON.stringify(join(root,'lib/cabin/r20ExternalCurrentness.ts'))};`);
buildSync({ entryPoints:[join(folder,'e.ts')], bundle:true, platform:'node', format:'cjs', target:'node22', outfile:join(folder,'e.cjs'), logLevel:'silent' });
const api = createRequire(import.meta.url)(join(folder,'e.cjs'));
test.after(() => rmSync(folder,{recursive:true,force:true}));
const sha = v => createHash('sha256').update(v).digest('hex');
const state = { memberRefDigest: sha('m'), epoch: 1, headDigest: sha('h') };
function run(pinFor, actualBucket) {
  const f = createR20H1R2FixtureScratch(api, { providerMutate: (p, d) => { p.bucketNameSha256 = actualBucket(d); } });
  const r = f.buildTrustRecord();
  for (const d of r.domains) if (pinFor(d.domain) !== undefined) d.expectedProviderBucketSha256 = pinFor(d.domain);
  const trust = f.admitTrust(r);
  const built = f.buildCompletionForState(state);
  return () => api.admitCabinR20FederatedCompletion(built.evidence, trust, built.expected);
}
test('G3 pinned identity: matching bucket admitted', () => {
  assert.ok(run(d => sha('good:'+d), d => sha('good:'+d))());
});
test('G3 pinned identity: attacker-chosen bucket refused', () => {
  assert.throws(run(d => sha('good:'+d), d => sha('evil:'+d)), /RETENTION_INVALID/);
});
test('G3 no pin (current packet behaviour): attacker-chosen bucket admitted', () => {
  assert.ok(run(() => undefined, d => sha('evil:'+d))());
});
