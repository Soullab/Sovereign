/**
 * Read and write design-record manifests (WU-2, #2422). One file per imported version,
 * plus a pointer to the current one, under <storage root>/record/. Written atomically
 * (temp file, then rename) with owner-only permissions. Never read from document content.
 */
import { randomBytes } from 'crypto';
import { mkdir, readFile, rename, writeFile } from 'fs/promises';
import path from 'path';

import { FULL_SHA, isValidEntry, type DesignRecordManifest } from './designRecord';
import { STANDINGS } from './standing';
import { storageRoot } from './store';

function recordDir(): string {
  return path.join(path.resolve(storageRoot()), 'record');
}

function manifestPath(sha: string): string {
  if (!FULL_SHA.test(sha)) throw new Error('A manifest is named by a full 40-character commit');
  return path.join(recordDir(), `manifest-${sha}.json`);
}

async function writeAtomic(file: string, body: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  await writeFile(tmp, body, { mode: 0o600, flag: 'wx' });
  await rename(tmp, file);
}

export async function writeManifest(manifest: DesignRecordManifest): Promise<void> {
  if (!isManifest(manifest)) throw new Error('Not a valid design-record manifest');
  await writeAtomic(manifestPath(manifest.sha), JSON.stringify(manifest, null, 2));
  await writeAtomic(path.join(recordDir(), 'current.json'), JSON.stringify({ sha: manifest.sha }));
}

function isManifest(value: unknown): value is DesignRecordManifest {
  const m = value as DesignRecordManifest;
  return !!m && m.kind === 'team_library_design_record' && m.version === 1 && FULL_SHA.test(m.sha) && Array.isArray(m.entries)
    && m.entries.every((e) => isValidEntry(e) && (STANDINGS as readonly string[]).includes(e.standing.standing));
}

/** The current manifest, or null if nothing has been imported yet. */
export async function readCurrentManifest(): Promise<DesignRecordManifest | null> {
  let pointer: { sha?: unknown };
  try {
    pointer = JSON.parse(await readFile(path.join(recordDir(), 'current.json'), 'utf8'));
  } catch {
    return null;
  }
  if (typeof pointer.sha !== 'string' || !FULL_SHA.test(pointer.sha)) return null;
  let body: string;
  try {
    body = await readFile(manifestPath(pointer.sha), 'utf8');
  } catch {
    throw new Error('The current design-record pointer names a manifest that is missing');
  }
  const parsed: unknown = JSON.parse(body);
  if (!isManifest(parsed) || parsed.sha !== pointer.sha) throw new Error('The current design-record manifest is malformed');
  return parsed;
}
