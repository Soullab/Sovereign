/**
 * Import the design record into the Team Library at one pinned repository version
 * (WU-2, Soullab/Sovereign#2422). Founder-run operator tooling; not reachable from any route.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/team-library/import-design-record.ts \
 *     --sha <commit> [--dry-run] [--member <founder member uuid>] [--embed] [--report <file.json>]
 *
 * The rules live in lib/teamLibrary/importRecord.ts. This file supplies git and the database.
 * - Documents are read with `git show <sha>:<path>`, never from the working tree, so
 *   uncommitted edits in a shared checkout cannot leak in. No shell is involved.
 * - Without --embed, passages are stored without embeddings (full-text search only). Local
 *   embedding was measured at 12–17 s per call on the Mac Studio, too slow for a bulk import.
 * - Exit 0 only if the manifest was written (or, for a dry run, nothing was refused);
 *   exit 2 if anything was refused, rejected or unsearchable.
 */
import { execFileSync } from 'child_process';
import { writeFileSync } from 'fs';

import { importDesignRecord, type TreeEntry } from '@/lib/teamLibrary/importRecord';
import { defaultIngestDeps, ingestDocument } from '@/lib/teamLibrary/ingest';
import { writeManifest } from '@/lib/teamLibrary/manifest';
import { findSourceByChecksum, getSource, sha256Hex } from '@/lib/teamLibrary/store';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function git(args: string[]): Buffer {
  return execFileSync('git', args, { maxBuffer: 256 * 1024 * 1024 });
}

async function main() {
  const shaArg = arg('sha');
  const dryRun = flag('dry-run');
  const memberId = arg('member') ?? null;
  if (!shaArg || !/^[0-9a-f]{7,40}$/i.test(shaArg)) throw new Error('--sha <commit> is required (hex, not a branch name)');
  if (!dryRun && (!memberId || !UUID.test(memberId))) throw new Error('--member <founder member uuid> is required unless --dry-run');

  const sha = git(['rev-parse', '--verify', `${shaArg}^{commit}`]).toString().trim();
  const started = Date.now();
  const ingestDeps = flag('embed') ? defaultIngestDeps : { ...defaultIngestDeps, embed: async () => [] as number[] };

  const report = await importDesignRecord({ sha, memberId, dryRun }, {
    tree: async (s): Promise<TreeEntry[]> => git(['ls-tree', '-r', '-z', s]).toString().split('\0').filter(Boolean).map((line) => {
      const tab = line.indexOf('\t');
      return { mode: line.slice(0, 6), path: line.slice(tab + 1) };
    }),
    read: async (s, p) => git(['show', `${s}:${p}`]),
    checksum: sha256Hex,
    existing: async (checksum) => {
      const found = await findSourceByChecksum(checksum);
      if (!found) return null;
      const row = await getSource(found.id);
      return { id: found.id, extracted: row?.extraction_status === 'extracted', chunks: row?.chunk_count ?? 0 };
    },
    ingest: (buffer, path) => ingestDocument({ buffer, filename: path, mime: 'text/markdown', memberId: memberId! }, ingestDeps),
    writeManifest,
    now: () => new Date().toISOString(),
  });

  const { entries, ...summary } = report;
  const out = { ...summary, embeddings: dryRun ? 'n/a' : flag('embed') ? 'local' : 'none (full-text only)', seconds: Number(((Date.now() - started) / 1000).toFixed(1)) };
  const reportPath = arg('report');
  if (reportPath) writeFileSync(reportPath, JSON.stringify({ ...out, entries: entries.map((e) => ({ path: e.path, standing: e.standing })) }, null, 2));
  console.log(JSON.stringify(out, null, 2));

  const problems = report.refused.length + report.rejected.length + report.unsearchable.length;
  if (problems) {
    console.error(`STOP: ${report.refused.length} refused (secret-shaped), ${report.rejected.length} rejected, ${report.unsearchable.length} unsearchable. ${dryRun ? 'Dry run: nothing written.' : 'No manifest was written; search still serves the previous version.'}`);
    process.exitCode = 2;
  }
}

main().then(() => process.exit(process.exitCode ?? 0), (error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
