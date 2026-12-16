'use client';

/**
 * Founder-only "Add to the Library" panel (founder ruling 2026-12-16, "Yes, build it").
 *
 * Uses only the existing, reviewed routes:
 *   POST  /api/admin/team-library             one file per request, founder only
 *   PATCH /api/admin/team-library/[sourceId]  set the founder's chosen standing
 *
 * The page shows this panel only when the server says `canImport`; the server still
 * checks founder on every request. Every import starts as 'working' (lib/teamLibrary/
 * authority.ts); the standing chosen here is the founder's own declaration, applied
 * right after import. A file already in the Library is left exactly as it is.
 * 'superseded' is not offered here: it needs a named successor.
 *
 * Origin (provenance): a file whose opening lines carry "Origin: …" is recorded as coming
 * from there; otherwise the Origin typed here is used, if any.
 *
 * Optionally the founder picks a collection (B6): each file is then added into it, so MAIA
 * can read it once that collection is open to MAIA. The POST still carries one file.
 */

import { useRef, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';

export type AddableStanding = 'foundational' | 'current' | 'working' | 'exploratory' | 'historical';

export const ADDABLE_STANDINGS: { value: AddableStanding; label: string }[] = [
  { value: 'foundational', label: 'Foundational' },
  { value: 'current', label: 'Current' },
  { value: 'working', label: 'Working' },
  { value: 'exploratory', label: 'Exploratory' },
  { value: 'historical', label: 'Historical' },
];

export const ACCEPTED_EXTENSIONS = '.md,.txt,.pdf,.epub,.docx';
/** Mirrors MAX_IMPORT_BYTES in lib/teamLibrary/ingest.ts (25 MB). */
export const MAX_BYTES = 25 * 1024 * 1024;

export type AddOutcome =
  | { name: string; kind: 'added'; standing: AddableStanding; note?: string }
  | { name: string; kind: 'added_working'; note: string }
  | { name: string; kind: 'already' }
  | { name: string; kind: 'failed'; note: string };

type Fetcher = (path: string, init?: RequestInit) => Promise<Response>;

async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : fallback;
  } catch {
    return fallback;
  }
}

/** "Origin: …" on one of a text file's first lines, if present. Exported for tests. */
export async function originInFile(file: File): Promise<string | null> {
  if (!/\.(md|markdown|txt)$/i.test(file.name)) return null;
  try {
    const head = (await file.slice(0, 2000).text()).split(/\r?\n/).slice(0, 8);
    for (const line of head) {
      const m = /^\s*(?:>\s*)?\*{0,2}Origin:?\*{0,2}\s*:?\s*(.+?)\s*$/i.exec(line);
      if (m && m[1]) return m[1].slice(0, 200);
    }
  } catch {
    /* no origin */
  }
  return null;
}

/** Add one file, then set its standing. Exported for tests. */
export async function addOne(
  file: File,
  standing: AddableStanding,
  fetcher: Fetcher = adminFetch,
  collectionId?: string,
  origin?: string,
): Promise<AddOutcome> {
  const name = file.name;
  if (file.size === 0) return { name, kind: 'failed', note: 'This file is empty.' };
  if (file.size > MAX_BYTES) return { name, kind: 'failed', note: 'This file is larger than 25 MB.' };

  const form = new FormData();
  form.append('file', file, file.name);
  if (collectionId) form.append('collectionId', collectionId);
  const from = (await originInFile(file)) ?? origin?.trim();
  if (from) form.append('origin', from);
  let res: Response;
  try {
    res = await fetcher('/api/admin/team-library', { method: 'POST', body: form, cache: 'no-store' });
  } catch {
    return { name, kind: 'failed', note: 'The Library could not be reached. Try again.' };
  }
  if (res.status === 409) return { name, kind: 'already' };
  if (res.status !== 201) return { name, kind: 'failed', note: await errorText(res, 'The Library could not add this file.') };

  let sourceId = '';
  let note: string | undefined;
  try {
    const body = (await res.json()) as { sourceId?: unknown; extraction?: unknown; notice?: unknown };
    sourceId = String(body.sourceId ?? '');
    if (body.extraction !== 'extracted') {
      note = typeof body.notice === 'string' && body.notice ? body.notice : 'Added, with no readable text taken from it.';
    }
  } catch {
    /* handled below */
  }
  if (standing === 'working') return note ? { name, kind: 'added', standing, note } : { name, kind: 'added', standing };
  if (!sourceId) return { name, kind: 'added_working', note: 'Added as Working. Set its standing again from the list.' };

  try {
    const set = await fetcher(`/api/admin/team-library/${encodeURIComponent(sourceId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ authority_state: standing }),
      cache: 'no-store',
    });
    if (set.ok) return note ? { name, kind: 'added', standing, note } : { name, kind: 'added', standing };
    return { name, kind: 'added_working', note: await errorText(set, 'Added as Working; the standing could not be set.') };
  } catch {
    return { name, kind: 'added_working', note: 'Added as Working; the standing could not be set.' };
  }
}

const LABEL: Record<AddableStanding, string> = Object.fromEntries(ADDABLE_STANDINGS.map((s) => [s.value, s.label])) as Record<
  AddableStanding,
  string
>;

export default function AddToLibrary({
  onAdded,
  onBusyChange,
  collections = [],
}: {
  onAdded: () => void;
  onBusyChange?: (busy: boolean) => void;
  /** The founder's collections; choosing one adds each file into it. */
  collections?: Array<{ id: string; name: string }>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [standing, setStanding] = useState<AddableStanding>('working');
  const [collectionId, setCollectionId] = useState('');
  const [origin, setOrigin] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<AddOutcome[]>([]);
  const [batchStanding, setBatchStanding] = useState<AddableStanding>('working');

  async function addAll() {
    if (files.length === 0 || busy) return;
    setBusy(true);
    onBusyChange?.(true);
    setBatchStanding(standing);
    setResults([]);
    setProgress(0);
    const done: AddOutcome[] = [];
    for (const file of files) {
      done.push(await addOne(file, standing, adminFetch, collectionId || undefined, origin || undefined));
      setProgress(done.length);
      setResults([...done]);
    }
    setBusy(false);
    onBusyChange?.(false);
    setFiles([]);
    if (input.current) input.current.value = '';
    onAdded();
  }

  const added = results.filter((r) => r.kind === 'added').length;

  return (
    <section aria-label="Add to the Library" className="dtw-surface space-y-4 p-5 sm:p-6">
      <div className="space-y-1">
        <h3 className="dtw-serif text-[22px] font-light leading-tight">Add to the Library</h3>
        <p className="text-sm text-white/55">
          Choose files and the standing they carry. Markdown, text, PDF, EPUB and Word files, up to 25 MB each. Each one is
          recorded under your name.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs text-white/50">
          <span className="block">Files</span>
          <input
            ref={input}
            type="file"
            multiple
            accept={ACCEPTED_EXTENSIONS}
            disabled={busy}
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            className="block text-sm text-white/80"
          />
        </label>
        <label className="space-y-1 text-xs text-white/50">
          <span className="block">Standing</span>
          <select
            value={standing}
            disabled={busy}
            onChange={(e) => setStanding(e.target.value as AddableStanding)}
            className="dtw-input rounded-lg px-3 py-1.5 text-sm"
          >
            {ADDABLE_STANDINGS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs text-white/50">
          <span className="block">Origin (if the file doesn&apos;t say)</span>
          <input
            value={origin}
            disabled={busy}
            maxLength={200}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="e.g. AIN Obsidian vault"
            className="dtw-input rounded-lg px-3 py-1.5 text-sm"
          />
        </label>
        {collections.length > 0 && (
          <label className="space-y-1 text-xs text-white/50">
            <span className="block">Collection</span>
            <select
              value={collectionId}
              disabled={busy}
              onChange={(e) => setCollectionId(e.target.value)}
              className="dtw-input rounded-lg px-3 py-1.5 text-sm"
            >
              <option value="">None</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => void addAll()}
          disabled={busy || files.length === 0}
          className="dtw-pill dtw-pill-primary"
        >
          {busy ? `Adding ${progress} of ${files.length}…` : files.length > 0 ? `Add ${files.length} as ${LABEL[standing]}` : 'Add'}
        </button>
      </div>

      {results.length > 0 && (
        <div className="space-y-2" aria-live="polite">
          {!busy && (
            <p className="text-sm text-white/70">
              {added} added as {LABEL[batchStanding]}.
            </p>
          )}
          <ul className="max-h-56 space-y-1 overflow-auto text-xs">
            {results.map((r, i) => (
              <li key={`${r.name}-${i}`} className="flex gap-2">
                <span className="text-white/60">{r.name}</span>
                {r.kind === 'added' && <span className="text-teal-200">added · {LABEL[r.standing]}</span>}
                {r.kind === 'added' && r.note && <span className="text-amber-100">{r.note}</span>}
                {r.kind === 'already' && <span className="text-white/45">already in the Library, left as it is</span>}
                {r.kind === 'added_working' && <span className="text-amber-100">{r.note}</span>}
                {r.kind === 'failed' && <span className="text-rose-200">{r.note}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
