/**
 * PRIVATE-CORPUS-01 (founder, 2026-12-13): book and corpus text leaves the public repository and the
 * image. MAIA keeps its governed knowledge through a private read-only mount at the same governed path,
 * where the unchanged J6 authority plane hashes the source when the process first resolves authority.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { ELEMENTAL_ALCHEMY_GOVERNED_SOURCE } from '../governedKnowledgeRegistry';
import { buildGlobalLibraryAuthoritySql, getGlobalLibraryAuthorityKeys } from '@/lib/library/globalRetrievalAuthority';
import { REPO_ROOT, testWithPrivateCorpus } from './privateCorpus';

const tracked = (...paths: string[]) =>
  execFileSync('git', ['ls-files', '--', ...paths], { cwd: REPO_ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);

/** A runtime root shaped like the production container: declaration + authority record, optional mounted source. */
function runtimeRoot(withSource: boolean): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'private-corpus-runtime-'));
  for (const rel of ['data/ain/corpus-admission.json', 'docs/corpus-authority/elemental-alchemy.md']) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, rel), path.join(root, rel));
  }
  if (withSource) {
    const rel = ELEMENTAL_ALCHEMY_GOVERNED_SOURCE.sourcePath;
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, rel), path.join(root, rel));
  }
  return root;
}

describe('PRIVATE-CORPUS-01 custody', () => {
  it('the repository tracks no corpus source text', () => {
    expect(tracked('data/ain/source')).toEqual([]);
  });

  it('the complete and near-complete Elemental Alchemy manuscripts are not tracked', () => {
    expect(tracked(
      'docs/book-studio/ELEMENTAL_ALCHEMY_MANUSCRIPT.md',
      'docs/book-studio/ELEMENTAL_ALCHEMY_REBUILT_COMPLETE_DRAFT.md',
      'docs/book-studio/ELEMENTAL_ALCHEMY_PROOF_PASS_01.md',
      'docs/book-studio/ELEMENTAL_ALCHEMY_FROM_ORIGINAL_FULL.md',
    )).toEqual([]);
    expect(tracked('docs/book-studio').filter((f) => /canvas-snapshot/.test(f))).toEqual([]);
  });

  it('git ignores the private locations so they cannot be re-added by accident', () => {
    const gi = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8');
    for (const line of ['data/ain/source/', 'docs/book-studio/ELEMENTAL_ALCHEMY_MANUSCRIPT.md',
      'docs/book-studio/ELEMENTAL_ALCHEMY_REBUILT_COMPLETE_DRAFT.md', 'docs/book-studio/ELEMENTAL_ALCHEMY_PROOF_PASS_01.md',
      'docs/book-studio/canvas-snapshot-*.json', 'private-book/', 'app/api/_backend/data/founder-knowledge/elemental-alchemy-full.json']) {
      expect([line, gi.split('\n').includes(line)]).toEqual([line, true]);
    }
  });

  it('the retired January edition is never tracked and never enters an image', () => {
    const jan = 'app/api/_backend/data/founder-knowledge/elemental-alchemy-full.json';
    expect(tracked(jan)).toEqual([]);
    const di = fs.readFileSync(path.join(REPO_ROOT, '.dockerignore'), 'utf8').split('\n');
    expect(di.includes(jan)).toBe(true);
  });

  it('without the private mount MAIA has no governed source to draw on, and nothing breaks', () => {
    const root = runtimeRoot(false);
    try {
      expect(getGlobalLibraryAuthorityKeys(root)).toEqual([]);
      expect(buildGlobalLibraryAuthoritySql('s', 2, root)).toEqual({ clause: ' AND FALSE', params: [] });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  testWithPrivateCorpus('with the private mount MAIA admits exactly the governed Elemental Alchemy source, by path and SHA-256', () => {
    const root = runtimeRoot(true);
    try {
      expect(getGlobalLibraryAuthorityKeys(root)).toEqual([{
        filePath: ELEMENTAL_ALCHEMY_GOVERNED_SOURCE.sourcePath,
        checksum: ELEMENTAL_ALCHEMY_GOVERNED_SOURCE.sourceSha256,
      }]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
