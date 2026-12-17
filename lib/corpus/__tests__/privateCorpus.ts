/**
 * PRIVATE-CORPUS-01 test seam. Corpus source text is private: it is never in the public
 * repository, and only machines that hold the private store (the founder's Mac, the
 * server's mounted copy) can run the frozen-witness tests against it. Elsewhere those
 * tests are skipped visibly. REQUIRE_PRIVATE_CORPUS=1 turns a missing store into a
 * failure, for runs that must prove MAIA's knowledge path (a release check on a machine
 * holding the store).
 */
import * as fs from 'fs';
import * as path from 'path';

import { ELEMENTAL_ALCHEMY_GOVERNED_SOURCE } from '../governedKnowledgeRegistry';

export const REPO_ROOT = path.resolve(__dirname, '../../..');
export const PRIVATE_CORPUS_PRESENT = fs.existsSync(path.join(REPO_ROOT, ELEMENTAL_ALCHEMY_GOVERNED_SOURCE.sourcePath));

if (!PRIVATE_CORPUS_PRESENT && process.env.REQUIRE_PRIVATE_CORPUS === '1') {
  throw new Error('REQUIRE_PRIVATE_CORPUS=1 but the private corpus source is not present at ' + ELEMENTAL_ALCHEMY_GOVERNED_SOURCE.sourcePath);
}

export const describeWithPrivateCorpus: jest.Describe = PRIVATE_CORPUS_PRESENT ? describe : describe.skip;
export const testWithPrivateCorpus: jest.It = PRIVATE_CORPUS_PRESENT ? test : test.skip;
