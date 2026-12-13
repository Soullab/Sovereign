/**
 * PRIVATE-CORPUS-01 test seam. Corpus source text is private: it is never in the public
 * repository. Tests that need only the governed source run where it is present (the
 * founder's Mac, the server's one-file mount); the canonical frozen witness needs the
 * full private store and runs only where all of it is present. Elsewhere those
 * tests are skipped visibly. REQUIRE_PRIVATE_CORPUS=1 turns a missing store into a
 * failure, for runs that must prove MAIA's knowledge path (a release check on a machine
 * holding the store).
 */
import * as fs from 'fs';
import * as path from 'path';

import { ELEMENTAL_ALCHEMY_GOVERNED_SOURCE } from '../governedKnowledgeRegistry';
import { EA_INGEST_CONTRACT } from '../eaIngestContract';

export const REPO_ROOT = path.resolve(__dirname, '../../..');
/** The governed Elemental Alchemy source is present (the server mount, or the founder's private copy). */
export const PRIVATE_CORPUS_PRESENT = fs.existsSync(path.join(REPO_ROOT, ELEMENTAL_ALCHEMY_GOVERNED_SOURCE.sourcePath));

function countCandidates(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) n += countCandidates(path.join(dir, e.name));
    else if (e.isFile() && /\.(md|txt)$/.test(e.name)) n += 1;
  }
  return n;
}

/** The full historical store exactly as last tracked (the canonical frozen witness needs all of it). */
export const CANONICAL_CORPUS_PRESENT = PRIVATE_CORPUS_PRESENT
  && countCandidates(path.join(REPO_ROOT, 'data/ain/source')) === EA_INGEST_CONTRACT.candidateCount;

if (process.env.REQUIRE_PRIVATE_CORPUS === '1' && !CANONICAL_CORPUS_PRESENT) {
  throw new Error(`REQUIRE_PRIVATE_CORPUS=1 but data/ain/source is not the full private store `
    + `(${EA_INGEST_CONTRACT.candidateCount} files with the governed Elemental Alchemy source)`);
}

export const describeWithPrivateCorpus: jest.Describe = PRIVATE_CORPUS_PRESENT ? describe : describe.skip;
export const testWithPrivateCorpus: jest.It = PRIVATE_CORPUS_PRESENT ? test : test.skip;
export const describeWithCanonicalCorpus: jest.Describe = CANONICAL_CORPUS_PRESENT ? describe : describe.skip;
export const testWithCanonicalCorpus: jest.It = CANONICAL_CORPUS_PRESENT ? test : test.skip;
