/**
 * Import orchestration for the design record (Team Library WU-2, #2422). A fake repository
 * tree and fake storage: no git, no database. Synthetic documents only.
 */
import { describe, expect, it } from '@jest/globals';
import { createHash } from 'crypto';

import type { DesignRecordManifest } from '../designRecord';
import { importDesignRecord, type ImportDeps, type TreeEntry } from '../importRecord';
import type { IngestResult } from '../ingest';

const SHA = '1'.repeat(40);
const MEMBER = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const sum = (b: Buffer) => createHash('sha256').update(b).digest('hex');

const FILES: Record<string, string> = {
  'docs/canon/CONSENT.md': '# Consent\n\n**Status:** RATIFIED by the founder.\n',
  'docs/design/ROOM.md': '# Room\n\nBuilt in lib/room.ts and lib/consent.ts.\n',
  'docs/design/COPY.md': '# Room\n\nBuilt in lib/room.ts and lib/consent.ts.\n', // byte-identical to ROOM.md? no: different heading below
  'docs/ops/DEPLOY.md': '# Ops\n',
  'docs/PRIORITY_THREAD_LOG.md': '## 2026-12-05\nFounder ruling: yes.\n',
  'lib/room.ts': 'export {}',
  'lib/consent.ts': 'export {}',
};
FILES['docs/design/COPY.md'] = FILES['docs/design/ROOM.md'];

function fakeDeps(over: Partial<ImportDeps> = {}, files = FILES, extraTree: TreeEntry[] = []) {
  const store = new Map<string, { id: string; extracted: boolean; chunks: number }>();
  const calls = { ingest: [] as string[], manifests: [] as DesignRecordManifest[], reads: [] as string[] };
  let next = 1;
  const deps: ImportDeps = {
    tree: async () => [...Object.keys(files).map((path) => ({ mode: '100644', path })), ...extraTree],
    read: async (sha, path) => {
      expect(sha).toBe(SHA);
      calls.reads.push(path);
      return Buffer.from(files[path] ?? '', 'utf8');
    },
    checksum: sum,
    existing: async (checksum) => store.get(checksum) ?? null,
    ingest: async (buffer, path): Promise<IngestResult> => {
      calls.ingest.push(path);
      const id = uuid(next++);
      store.set(sum(buffer), { id, extracted: true, chunks: 1 });
      return { status: 'imported', sourceId: id, checksum: sum(buffer), extraction: 'extracted', chunks: 1, embedded: 0, notice: null };
    },
    writeManifest: async (m) => { calls.manifests.push(m); },
    now: () => '2026-12-05T00:00:00Z',
    ...over,
  };
  return { deps, calls, store };
}

describe('importDesignRecord', () => {
  it('reads only allowlisted regular files at the named commit, and writes one manifest', async () => {
    const { deps, calls } = fakeDeps({}, FILES, [{ mode: '120000', path: 'docs/canon/LINK.md' }, { mode: '160000', path: 'docs/design/SUB.md' }]);
    const r = await importDesignRecord({ sha: SHA, memberId: MEMBER, dryRun: false }, deps);
    expect(calls.reads.sort()).toEqual(['docs/PRIORITY_THREAD_LOG.md', 'docs/canon/CONSENT.md', 'docs/design/COPY.md', 'docs/design/ROOM.md']);
    expect(r.manifestWritten).toBe(true);
    expect(calls.manifests).toHaveLength(1);
    const m = calls.manifests[0];
    expect(m.sha).toBe(SHA);
    expect(m.entries.map((e) => [e.path, e.standing.standing, e.perPassage])).toEqual([
      ['docs/PRIORITY_THREAD_LOG.md', 'considered', true],
      ['docs/canon/CONSENT.md', 'ruled', false],
      ['docs/design/COPY.md', 'code_exists', false],
      ['docs/design/ROOM.md', 'code_exists', false],
    ]);
    // Identical bytes are stored once and reused for the second path.
    expect(calls.ingest).toEqual(['docs/PRIORITY_THREAD_LOG.md', 'docs/canon/CONSENT.md', 'docs/design/COPY.md']);
    expect(r).toMatchObject({ imported: 3, reused: 1 });
  });

  it('is idempotent: a second run at the same commit ingests nothing', async () => {
    const { deps, calls } = fakeDeps();
    await importDesignRecord({ sha: SHA, memberId: MEMBER, dryRun: false }, deps);
    calls.ingest.length = 0;
    const again = await importDesignRecord({ sha: SHA, memberId: MEMBER, dryRun: false }, deps);
    expect(calls.ingest).toEqual([]);
    expect(again).toMatchObject({ imported: 0, reused: 4, manifestWritten: true });
  });

  it('writes nothing on a dry run', async () => {
    const { deps, calls } = fakeDeps({ ingest: async () => { throw new Error('must not ingest'); }, existing: async () => { throw new Error('must not query'); } });
    const r = await importDesignRecord({ sha: SHA, memberId: null, dryRun: true }, deps);
    expect(calls.manifests).toEqual([]);
    expect(r).toMatchObject({ mode: 'dry-run (nothing written)', documents: 4, manifestWritten: false });
    expect(r.byStanding).toMatchObject({ ruled: 1, code_exists: 2, considered: 1 });
  });

  it('refuses a secret-shaped file by path and pattern name, and then writes no manifest', async () => {
    const files = { ...FILES, 'docs/specs/LEAK.md': `key AKIA${'B'.repeat(16)}` };
    const { deps, calls } = fakeDeps({}, files);
    const r = await importDesignRecord({ sha: SHA, memberId: MEMBER, dryRun: false }, deps);
    expect(r.refused).toEqual([{ path: 'docs/specs/LEAK.md', shapes: ['aws_access_key'] }]);
    expect(JSON.stringify(r)).not.toContain('AKIA');
    expect(calls.ingest).not.toContain('docs/specs/LEAK.md');
    expect(calls.manifests).toEqual([]);
    expect(r.manifestWritten).toBe(false);
  });

  it('reports a document whose text was not extracted, keeps it out, and writes no manifest', async () => {
    const { deps, calls } = fakeDeps({
      ingest: async (buffer): Promise<IngestResult> => ({ status: 'imported', sourceId: uuid(9), checksum: sum(buffer), extraction: 'failed', chunks: 0, embedded: 0, notice: 'x' }),
    });
    const r = await importDesignRecord({ sha: SHA, memberId: MEMBER, dryRun: false }, deps);
    expect(r.unsearchable.length).toBeGreaterThan(0);
    expect(r.unsearchable[0].reason).toBe('extraction failed');
    expect(calls.manifests).toEqual([]);
  });

  it('reports a previously stuck source on re-import instead of silently reusing it', async () => {
    const { deps, store } = fakeDeps();
    store.set(sum(Buffer.from(FILES['docs/canon/CONSENT.md'])), { id: uuid(7), extracted: false, chunks: 0 });
    const r = await importDesignRecord({ sha: SHA, memberId: MEMBER, dryRun: false }, deps);
    expect(r.unsearchable).toEqual([{ path: 'docs/canon/CONSENT.md', reason: 'text was not extracted' }]);
    expect(r.manifestWritten).toBe(false);
  });

  it('needs a full commit, and a member for a real import', async () => {
    const { deps } = fakeDeps();
    await expect(importDesignRecord({ sha: 'abc1234', memberId: MEMBER, dryRun: false }, deps)).rejects.toThrow(/full 40-character/);
    await expect(importDesignRecord({ sha: SHA, memberId: null, dryRun: false }, deps)).rejects.toThrow(/member/);
  });
});
