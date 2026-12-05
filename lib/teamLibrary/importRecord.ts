/**
 * Import the design record at one pinned repository version (WU-2, #2422).
 *
 * The orchestration only. Git access, ingest, storage and the manifest are injected, so
 * the rules are testable without a repository or a database:
 *
 * - only regular files on allowlisted paths are read, at the named commit;
 * - a file with secret-shaped content is refused by path and pattern name, and ANY refusal
 *   means no manifest is written, so search keeps serving the previous version;
 * - a document whose text could not be extracted, or that yielded no passages, is reported
 *   and left out of the manifest (it could not be found anyway); the import then fails;
 * - identical bytes already in the library are reused without a new ingest or event;
 * - a dry run reads and classifies everything and writes nothing.
 */
import { DESIGN_RECORD_FILES, DESIGN_RECORD_FOLDERS, isDesignRecordPath, secretShapes, type DesignRecordManifest, type ManifestEntry } from './designRecord';
import type { IngestResult } from './ingest';
import { classifyDocument, PRIORITY_LOG_PATH, STANDINGS, type Standing, type StandingResult } from './standing';

export interface TreeEntry {
  mode: string;
  path: string;
}

export interface ImportDeps {
  /** Every entry in the commit's tree. */
  tree: (sha: string) => Promise<TreeEntry[]>;
  /** The bytes of one path at the commit. */
  read: (sha: string, path: string) => Promise<Buffer>;
  checksum: (buffer: Buffer) => string;
  /** An existing source with these exact bytes, with its extraction outcome. */
  existing: (checksum: string) => Promise<{ id: string; extracted: boolean; chunks: number } | null>;
  ingest: (buffer: Buffer, path: string) => Promise<IngestResult>;
  writeManifest: (manifest: DesignRecordManifest) => Promise<void>;
  now: () => string;
}

export interface ImportOptions {
  sha: string;
  memberId: string | null;
  dryRun: boolean;
}

export interface ImportReport {
  mode: 'dry-run (nothing written)' | 'import';
  sha: string;
  documents: number;
  bytes: number;
  perFolder: Record<string, Record<string, number>>;
  byStanding: Record<Standing, number>;
  refused: Array<{ path: string; shapes: string[] }>;
  rejected: Array<{ path: string; reason: string }>;
  unsearchable: Array<{ path: string; reason: string }>;
  imported: number;
  reused: number;
  passagesStored: number;
  manifestWritten: boolean;
  entries: ManifestEntry[];
}

const REGULAR_FILE = new Set(['100644', '100755']);

function folderOf(p: string): string {
  return DESIGN_RECORD_FOLDERS.find((f) => p.startsWith(f)) ?? p;
}

export async function importDesignRecord(opts: ImportOptions, deps: ImportDeps): Promise<ImportReport> {
  if (!/^[0-9a-f]{40}$/.test(opts.sha)) throw new Error('Import needs a full 40-character commit');
  if (!opts.dryRun && !opts.memberId) throw new Error('A real import needs the importing member');

  const tree = await deps.tree(opts.sha);
  const existsAtSha = new Set(tree.map((t) => t.path));
  const paths = tree.filter((t) => REGULAR_FILE.has(t.mode) && isDesignRecordPath(t.path)).map((t) => t.path).sort();

  const report: ImportReport = {
    mode: opts.dryRun ? 'dry-run (nothing written)' : 'import',
    sha: opts.sha,
    documents: paths.length,
    bytes: 0,
    perFolder: {},
    byStanding: Object.fromEntries(STANDINGS.map((s) => [s, 0])) as Record<Standing, number>,
    refused: [],
    rejected: [],
    unsearchable: [],
    imported: 0,
    reused: 0,
    passagesStored: 0,
    manifestWritten: false,
    entries: [],
  };

  for (const path of paths) {
    const buffer = await deps.read(opts.sha, path);
    report.bytes += buffer.length;
    const text = buffer.toString('utf8');
    const count = (report.perFolder[folderOf(path)] ??= { documents: 0 });
    count.documents += 1;

    const shapes = secretShapes(text);
    if (shapes.length) {
      report.refused.push({ path, shapes });
      count.refused = (count.refused ?? 0) + 1;
      continue;
    }

    const perPassage = path === PRIORITY_LOG_PATH;
    const standing: StandingResult = perPassage
      ? { standing: 'considered', reasons: ['priority log: classified entry by entry at search time'] }
      : classifyDocument({ path, text, pathExists: (p) => existsAtSha.has(p) });

    let sourceId = '(dry-run)';
    let checksum = '(dry-run)';
    if (!opts.dryRun) {
      checksum = deps.checksum(buffer);
      const prior = await deps.existing(checksum);
      if (prior) {
        if (!prior.extracted || prior.chunks === 0) {
          report.unsearchable.push({ path, reason: prior.extracted ? 'no passages' : 'text was not extracted' });
          continue;
        }
        report.reused += 1;
        sourceId = prior.id;
      } else {
        const result = await deps.ingest(buffer, path);
        if (result.status === 'rejected') {
          report.rejected.push({ path, reason: result.reason });
          continue;
        }
        if (result.status === 'imported' && (result.extraction !== 'extracted' || result.chunks === 0)) {
          report.unsearchable.push({ path, reason: result.extraction !== 'extracted' ? `extraction ${result.extraction}` : 'no passages' });
          continue;
        }
        if (result.status === 'imported') {
          report.imported += 1;
          report.passagesStored += result.chunks;
        } else {
          report.reused += 1; // lost a race with an identical import
        }
        sourceId = result.sourceId;
      }
    }

    count[standing.standing] = (count[standing.standing] ?? 0) + 1;
    report.byStanding[standing.standing] += 1;
    report.entries.push({ path, sourceId, checksum, standing, perPassage });
  }

  const clean = report.refused.length === 0 && report.rejected.length === 0 && report.unsearchable.length === 0;
  if (!opts.dryRun && clean) {
    await deps.writeManifest({
      kind: 'team_library_design_record',
      version: 1,
      sha: opts.sha,
      importedAt: deps.now(),
      importedBy: opts.memberId!,
      folders: [...DESIGN_RECORD_FOLDERS],
      files: [...DESIGN_RECORD_FILES],
      entries: report.entries,
      refused: [],
    });
    report.manifestWritten = true;
  }
  return report;
}
