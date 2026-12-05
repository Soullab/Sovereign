/** Allowlist, secret refusal, manifest and search grouping (Team Library WU-2, #2422). */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

import { isDesignRecordPath, secretShapes, type DesignRecordManifest, type ManifestEntry } from '../designRecord';
import { readCurrentManifest, writeManifest } from '../manifest';
import { normalizeQuery, searchDesignRecord, type ChunkHit, type SearchDeps } from '../search';

const SHA = 'a'.repeat(40);

describe('the allowlist', () => {
  it.each(['docs/canon/X.md', 'docs/design/sub/Y.md', 'docs/specs/Z.md', 'docs/architecture/A.md', 'docs/governance/G.md', 'docs/standards/S.md', 'docs/PRIORITY_THREAD_LOG.md'])('admits %s', (p) => {
    expect(isDesignRecordPath(p)).toBe(true);
  });
  it.each(['docs/ops/DEPLOY.md', 'docs/programme/J.md', 'docs/business/B.md', 'docs/pitch/P.md', 'docs/research/R.md', 'docs/canon/X.txt', 'docs/canon/../ops/X.md', '/docs/canon/X.md', 'docs/OTHER.md', 'README.md'])('refuses %s', (p) => {
    expect(isDesignRecordPath(p)).toBe(false);
  });
});

describe('secret-shaped content', () => {
  it.each([
    ['-----BEGIN OPENSSH PRIVATE KEY-----', 'private_key_block'],
    [`sk-ant-${'x'.repeat(30)}`, 'anthropic_key'],
    [`AKIA${'A'.repeat(16)}`, 'aws_access_key'],
    [`ghp_${'a'.repeat(36)}`, 'github_token'],
    ['postgresql://soullab:hunter2secret@db:5432/x', 'url_with_password'],
  ])('flags %s as %s, by name only', (text, name) => {
    expect(secretShapes(`before ${text} after`)).toEqual([name]);
  });
  it('ignores placeholders and password-less URLs', () => {
    expect(secretShapes('postgresql://soullab@localhost:5432/maia_consciousness')).toEqual([]);
    expect(secretShapes('postgres://user:${DB_PASSWORD}@host/db and redis://u:<password>@h')).toEqual([]);
  });
});

describe('the manifest', () => {
  let dir: string;
  const saved = process.env.TEAM_LIBRARY_STORAGE_PATH;
  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'tl-manifest-'));
    process.env.TEAM_LIBRARY_STORAGE_PATH = dir;
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
    if (saved === undefined) delete process.env.TEAM_LIBRARY_STORAGE_PATH; else process.env.TEAM_LIBRARY_STORAGE_PATH = saved;
  });

  const manifest = (sha: string): DesignRecordManifest => ({ kind: 'team_library_design_record', version: 1, sha, importedAt: 'now', importedBy: 'm', folders: [], files: [], entries: [], refused: [] });

  it('round-trips, and the newest import becomes current', async () => {
    expect(await readCurrentManifest()).toBeNull();
    await writeManifest(manifest(SHA));
    await writeManifest(manifest('b'.repeat(40)));
    expect((await readCurrentManifest())?.sha).toBe('b'.repeat(40));
  });

  it('refuses to write or read a manifest with an entry outside the design record', async () => {
    const bad = { ...manifest('c'.repeat(40)), entries: [{ path: 'docs/ops/DEPLOY.md', sourceId: '11111111-1111-1111-1111-111111111111', checksum: 'd'.repeat(64), perPassage: false, standing: { standing: 'ruled' as const, reasons: [] } }] };
    await expect(writeManifest(bad)).rejects.toThrow(/Not a valid/);
    writeFileSync(path.join(dir, 'record', `manifest-${'c'.repeat(40)}.json`), JSON.stringify(bad));
    writeFileSync(path.join(dir, 'record', 'current.json'), JSON.stringify({ sha: 'c'.repeat(40) }));
    await expect(readCurrentManifest()).rejects.toThrow(/malformed/);
  });

  it('refuses an abbreviated or malformed commit, and a tampered pointer', async () => {
    await expect(writeManifest(manifest('abc1234'))).rejects.toThrow(/Not a valid/);
    writeFileSync(path.join(dir, 'record', 'current.json'), JSON.stringify({ sha: '../../etc/passwd' }));
    expect(await readCurrentManifest()).toBeNull();
  });
});

describe('search', () => {
  const entry = (p: string, sourceId: string, standing: ManifestEntry['standing'], perPassage = false): ManifestEntry => ({ path: p, sourceId, checksum: 'c', standing, perPassage });
  const M: DesignRecordManifest = {
    kind: 'team_library_design_record', version: 1, sha: SHA, importedAt: 'now', importedBy: 'm', folders: [], files: [], refused: [],
    entries: [
      entry('docs/canon/CONSENT.md', 's-canon', { standing: 'ruled', reasons: ['status line: "RATIFIED"'] }),
      entry('docs/design/ROOM.md', 's-design', { standing: 'designed', reasons: ['design folder; names no code paths'] }),
      entry('docs/design/ROOM_COPY.md', 's-design', { standing: 'designed', reasons: ['design folder; names no code paths'] }),
      entry('docs/PRIORITY_THREAD_LOG.md', 's-log', { standing: 'considered', reasons: ['per passage'] }, true),
    ],
  };
  const hit = (source_id: string, rank: number, content: string, authority_state: ChunkHit['authority_state'] = 'working'): ChunkHit =>
    ({ source_id, chunk_index: 0, anchor: 'chunk 1 of 1', authority_state, rank, passage: `…«consent» ${content}`, content });

  const deps = (rows: ChunkHit[]): SearchDeps & { seen: string[][] } => {
    const seen: string[][] = [];
    return { seen, manifest: async () => M, hits: async (_q, sources) => { seen.push(sources.map((x) => x.id)); return rows; } };
  };

  it('groups by standing in a fixed order, with path, version and reasons', async () => {
    const d = deps([hit('s-design', 0.9, 'room'), hit('s-canon', 0.5, 'canon'), hit('s-log', 0.4, 'founder ruling: yes'), hit('s-log', 0.3, 'lane on HOLD')]);
    const out = await searchDesignRecord('  group   consent ', d);
    if (!out.ok) throw new Error(out.error);
    expect(out.query).toBe('group consent');
    expect(out.sha).toBe(SHA);
    expect(out.groups.map((g) => g.standing)).toEqual(['ruled', 'designed', 'held']);
    expect(out.groups[0].results.map((r) => r.path)).toEqual(['docs/canon/CONSENT.md', 'docs/PRIORITY_THREAD_LOG.md']);
    expect(out.groups[1].results[0]).toMatchObject({ path: 'docs/design/ROOM.md', alsoAt: ['docs/design/ROOM_COPY.md'] });
    expect(out.documents).toBe(3);
    expect(out.notice).toContain('not a claim that anything is live');
    expect(d.seen[0].sort()).toEqual(['s-canon', 's-design', 's-log']);
  });

  it('shows identical copies separately when their standings differ', async () => {
    const twin: DesignRecordManifest = { ...M, entries: [
      entry('docs/canon/TWIN.md', 's-twin', { standing: 'unclassified', reasons: ['canon, no marker'] }),
      entry('docs/design/TWIN.md', 's-twin', { standing: 'designed', reasons: ['design folder'] }),
    ] };
    const out = await searchDesignRecord('consent', { manifest: async () => twin, hits: async () => [hit('s-twin', 0.5, 'x')] });
    if (!out.ok) throw new Error(out.error);
    expect(out.groups.map((g) => [g.standing, g.results[0].path, g.results[0].alsoAt])).toEqual([
      ['designed', 'docs/design/TWIN.md', []],
      ['unclassified', 'docs/canon/TWIN.md', []],
    ]);
  });

  it('applies a founder authority over the derived standing', async () => {
    const out = await searchDesignRecord('consent', deps([hit('s-canon', 0.5, 'x', 'superseded')]));
    if (!out.ok) throw new Error(out.error);
    expect(out.groups[0]).toMatchObject({ standing: 'superseded', results: [{ reasons: ['founder set authority: superseded', 'derived: status line: "RATIFIED"'] }] });
  });

  it('drops rows outside the manifest and caps passages per document', async () => {
    const out = await searchDesignRecord('consent', deps([hit('s-stranger', 1, 'x'), hit('s-canon', 0.5, 'a'), hit('s-canon', 0.4, 'b'), hit('s-canon', 0.3, 'c')]));
    if (!out.ok) throw new Error(out.error);
    expect(out.groups).toHaveLength(1);
    expect(out.groups[0].results[0].passages).toHaveLength(2);
  });

  it('refuses a bad query and reports when nothing is imported', async () => {
    expect(await searchDesignRecord('x', deps([]))).toEqual({ ok: false, error: 'invalid_query' });
    expect(await searchDesignRecord(42, deps([]))).toEqual({ ok: false, error: 'invalid_query' });
    expect(await searchDesignRecord('consent', { manifest: async () => null, hits: async () => [] })).toEqual({ ok: false, error: 'not_imported' });
    expect(normalizeQuery(`a\u0000b${'c'.repeat(300)}`)).toBeNull();
  });
});
