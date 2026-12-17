'use client';

/**
 * Team Library pilot panels (MKA-10; founder rulings F-A, F-B, F-C, D1, D2 — 2026-12-07).
 *
 * - AddPanel: the founder, or a named contributor, adds many files at once (or a whole folder
 *   on desktop). Documents go straight in; each image waits for a few words about it (F-B).
 * - SearchPanel: find passages across the Library; each hit opens its source.
 * - SuggestionsPanel (founder): possible duplicates and versions. Nothing changes until the
 *   founder chooses an action here (D2).
 * - CollectionsPanel (founder): declare a collection, name contributors one at a time, and
 *   decide whether MAIA may read it in the founder's own conversation (F-C).
 */

import { useEffect, useRef, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';

export interface Collection {
  id: string;
  name: string;
  maia_readable: boolean;
  reader_scope?: 'founder' | 'team';
  item_count: number;
  contributors: Array<{ member_id: string; name: string | null }>;
}

const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;
const ACCEPT = '.pdf,.docx,.epub,.md,.markdown,.txt,.png,.jpg,.jpeg,.webp';

type ItemState = 'waiting' | 'needs_words' | 'adding' | 'added' | 'duplicate' | 'refused';
interface QueueItem {
  key: string;
  file: File;
  isImage: boolean;
  description: string;
  state: ItemState;
  message: string;
}

const STATE_LABEL: Record<ItemState, string> = {
  waiting: 'Ready',
  needs_words: 'Add a few words about this image',
  adding: 'Adding…',
  added: 'Added',
  duplicate: 'Already in the Library',
  refused: 'Not added',
};

export function AddPanel({
  isFounder,
  collections,
  contributeTo,
  onAdded,
}: {
  isFounder: boolean;
  collections: Collection[];
  contributeTo: string[];
  onAdded: () => void;
}) {
  const choices = isFounder ? collections : collections.filter((c) => contributeTo.includes(c.id));
  const [picked, setCollectionId] = useState<string>('');
  // A contributor always adds into one of their own collections; the founder may add to the Library only.
  const collectionId = isFounder || choices.some((c) => c.id === picked) ? picked : choices[0]?.id ?? '';
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [busy, setBusy] = useState(false);
  const folderRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    folderRef.current?.setAttribute('webkitdirectory', '');
  }, []);

  if (!isFounder && choices.length === 0) return null;

  const addFiles = (files: FileList | File[]) => {
    const next = Array.from(files)
      .filter((f) => !f.name.startsWith('.'))
      .map((file, i) => {
        const isImage = IMAGE_EXT.test(file.name);
        return {
          key: `${Date.now()}-${i}-${file.name}`,
          file,
          isImage,
          description: '',
          state: (isImage ? 'needs_words' : 'waiting') as ItemState,
          message: '',
        };
      });
    setQueue((q) => [...q, ...next]);
  };

  const update = (key: string, patch: Partial<QueueItem>) =>
    setQueue((q) => q.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const addAll = async () => {
    setBusy(true);
    for (const item of queue) {
      if (item.state !== 'waiting') continue;
      update(item.key, { state: 'adding' });
      const form = new FormData();
      form.set('file', item.file, item.file.name);
      if (item.description.trim()) form.set('description', item.description.trim());
      if (collectionId) form.set('collectionId', collectionId);
      try {
        const res = await adminFetch('/api/admin/team-library', { method: 'POST', body: form });
        const body = (await res.json().catch(() => ({}))) as { error?: string; existingTitle?: string; notice?: string | null };
        if (res.status === 201) update(item.key, { state: 'added', message: body.notice ?? '' });
        else if (res.status === 409) update(item.key, { state: 'duplicate', message: body.existingTitle ? `Same file as “${body.existingTitle}”` : '' });
        else update(item.key, { state: 'refused', message: body.error ?? `Not added (${res.status})` });
      } catch {
        update(item.key, { state: 'refused', message: 'The connection dropped. Try this one again.' });
      }
    }
    setBusy(false);
    onAdded();
  };

  const ready = queue.filter((q) => q.state === 'waiting').length;

  return (
    <section className="space-y-4 rounded-xl border border-teal-400/20 bg-teal-400/[0.03] p-5" aria-label="Add to the Library">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">Add to the Library</h3>
          <p className="text-sm text-white/55">
            Bring documents as they are: PDF, Word, EPUB, Markdown or text. Images (PNG, JPG, WebP) are kept as a clean review copy
            with your description. Audio, video and original artwork stay in the vault.
          </p>
        </div>
        <label className="text-sm text-white/70">
          <span className="mr-2">Into</span>
          <select
            value={collectionId}
            onChange={(e) => setCollectionId(e.target.value)}
            className="rounded-lg border border-white/15 bg-[#0d1117] px-2 py-1.5 text-sm text-white [color-scheme:dark]"
          >
            {isFounder && <option value="">The Library only</option>}
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          addFiles(e.dataTransfer.files);
        }}
        className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-white/20 p-5 text-sm text-white/60"
      >
        <span>Drop files here, or</span>
        <label className="cursor-pointer rounded-lg border border-white/15 px-3 py-1.5 hover:bg-white/5">
          choose files
          <input type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => e.target.files && addFiles(e.target.files)} />
        </label>
        <label className="hidden cursor-pointer rounded-lg border border-white/15 px-3 py-1.5 hover:bg-white/5 sm:inline-block">
          choose a folder
          <input ref={folderRef} type="file" multiple className="sr-only" onChange={(e) => e.target.files && addFiles(e.target.files)} />
        </label>
      </div>

      {queue.length > 0 && (
        <ul className="divide-y divide-white/5 rounded-lg border border-white/10">
          {queue.map((item) => (
            <li key={item.key} className="space-y-2 px-3 py-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate text-white/85">{item.file.name}</span>
                <span className={item.state === 'refused' ? 'text-rose-200' : item.state === 'added' ? 'text-teal-200' : 'text-white/50'}>
                  {STATE_LABEL[item.state]}
                </span>
              </div>
              {item.message && <p className="text-xs text-white/50">{item.message}</p>}
              {item.isImage && (item.state === 'needs_words' || item.state === 'waiting') && (
                <textarea
                  rows={2}
                  maxLength={4000}
                  placeholder="What does this image show, and what is it for?"
                  value={item.description}
                  onChange={(e) =>
                    update(item.key, { description: e.target.value, state: e.target.value.trim() ? 'waiting' : 'needs_words' })
                  }
                  className="w-full rounded-lg border border-white/15 bg-transparent p-2 text-sm"
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {queue.length > 0 && (
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={busy || ready === 0}
            onClick={addAll}
            className="rounded-lg bg-teal-500/80 px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
          >
            {busy ? 'Adding…' : `Add ${ready} ${ready === 1 ? 'file' : 'files'}`}
          </button>
          <button type="button" disabled={busy} onClick={() => setQueue([])} className="text-xs text-white/50 hover:text-white">
            Clear the list
          </button>
        </div>
      )}
    </section>
  );
}

interface Hit {
  source_id: string;
  title: string;
  contributor_name: string | null;
  passage: number;
  snippet: string;
}

export function SearchPanel({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState('');

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) return;
    setError('');
    try {
      const res = await adminFetch(`/api/admin/team-library/search?q=${encodeURIComponent(q.trim())}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      setHits(((await res.json()) as { hits: Hit[] }).hits);
    } catch {
      setError('Search is unavailable just now.');
    }
  };

  return (
    <section className="space-y-3" aria-label="Search the Library">
      <form onSubmit={run} className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search everything in the Library"
          className="flex-1 rounded-lg border border-white/15 bg-transparent px-3 py-2 text-sm"
        />
        <button type="submit" className="rounded-lg border border-white/15 px-4 py-2 text-sm hover:bg-white/5">
          Search
        </button>
      </form>
      {error && <p className="text-sm text-rose-200">{error}</p>}
      {hits && hits.length === 0 && <p className="text-sm text-white/45">Nothing in the Library matches that yet.</p>}
      {hits && hits.length > 0 && (
        <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
          {hits.map((h) => (
            <li key={`${h.source_id}:${h.passage}`}>
              <button type="button" onClick={() => onOpen(h.source_id)} className="w-full px-4 py-3 text-left hover:bg-white/[0.03]">
                <span className="block text-white/90">
                  {h.title} <span className="text-xs text-white/40">· passage {h.passage}{h.contributor_name ? ` · from ${h.contributor_name}` : ''}</span>
                </span>
                <span className="mt-1 block text-sm text-white/60">{h.snippet}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface Suggestion {
  type: 'same_text' | 'possible_version';
  older: { id: string; title: string; created_at: string };
  newer: { id: string; title: string; created_at: string };
  evidence: { similarity: number | null };
  proposal: 'withdraw_newer_copy' | 'mark_older_superseded';
}

export function SuggestionsPanel({ onChanged, version = 0 }: { onChanged: () => void; version?: number }) {
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [message, setMessage] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void adminFetch('/api/admin/team-library/suggestions', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { suggestions: [] }))
      .then((b: { suggestions: Suggestion[] }) => live && setItems(b.suggestions))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [tick, version]);

  if (!items || items.length === 0) return null;

  const apply = async (s: Suggestion) => {
    const sure = s.proposal === 'withdraw_newer_copy'
      ? window.confirm(`Withdraw “${s.newer.title}”? It has the same text as “${s.older.title}”. This removes the copy and everything made from it.`)
      : window.confirm(`Mark “${s.older.title}” as replaced by “${s.newer.title}”?`);
    if (!sure) return;
    const res = s.proposal === 'withdraw_newer_copy'
      ? await adminFetch(`/api/admin/team-library/${s.newer.id}`, { method: 'DELETE' })
      : await adminFetch(`/api/admin/team-library/${s.older.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ authority_state: 'superseded', superseded_by_id: s.newer.id }),
        });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setMessage(res.ok ? 'Done.' : body.error ?? 'That did not work just now.');
    setTick((n) => n + 1);
    onChanged();
  };

  return (
    <section className="space-y-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.03] p-5" aria-label="Possible duplicates">
      <h3 className="text-lg font-semibold">Possible duplicates and versions</h3>
      <p className="text-sm text-white/55">Suggestions only, for you to decide. Nothing changes unless you choose it here.</p>
      {message && <p className="text-sm text-white/70">{message}</p>}
      <ul className="space-y-2">
        {items.map((s) => (
          <li key={`${s.older.id}:${s.newer.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 px-3 py-2 text-sm">
            <span>
              {s.type === 'same_text' ? 'Same text: ' : 'Looks like a newer version: '}
              <span className="text-white/90">{s.older.title}</span> → <span className="text-white/90">{s.newer.title}</span>
            </span>
            <button type="button" onClick={() => apply(s)} className="rounded-lg border border-white/15 px-3 py-1 text-xs hover:bg-white/5">
              {s.proposal === 'withdraw_newer_copy' ? 'Withdraw the copy' : 'Mark the older one as replaced'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CollectionsPanel({
  collections,
  eligible,
  onChanged,
}: {
  collections: Collection[];
  eligible: Array<{ id: string; name: string | null }>;
  onChanged: () => void;
}) {
  const [name, setName] = useState('');
  const [pick, setPick] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');

  const act = async (body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    const res = await adminFetch('/api/admin/team-library/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const b = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    setMessage(res.ok ? b.message ?? 'Done.' : b.error ?? 'That did not work just now.');
    onChanged();
  };

  return (
    <section className="space-y-4 rounded-xl border border-white/10 p-5" aria-label="Collections">
      <h3 className="text-lg font-semibold">Collections</h3>
      <p className="text-sm text-white/55">
        You name each contributor, one person at a time. Everyone with admin support reads the whole Library as before.
        MAIA reads a collection only when you allow it. Share it with the team, and team members can ask MAIA about it too.
      </p>
      {message && <p className="text-sm text-white/70">{message}</p>}
      {collections.map((c) => (
        <div key={c.id} className="space-y-2 rounded-lg border border-white/10 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-white/90">
              {c.name} <span className="text-xs text-white/40">· {c.item_count} items</span>
            </span>
            <label className="flex items-center gap-2 text-xs text-white/70">
              <input
                type="checkbox"
                checked={c.maia_readable}
                onChange={(e) =>
                  act(
                    { action: 'set_maia_readable', collectionId: c.id, readable: e.target.checked },
                    e.target.checked ? `Let MAIA read “${c.name}” when you ask her, citing each source?` : undefined,
                  )
                }
              />
              MAIA may read this in my conversations
            </label>
            <label className="flex items-center gap-2 text-xs text-white/70">
              <input
                type="checkbox"
                checked={c.reader_scope === 'team'}
                onChange={(e) =>
                  act(
                    { action: 'set_reader_scope', collectionId: c.id, scope: e.target.checked ? 'team' : 'founder' },
                    e.target.checked ? `Let team members ask MAIA about “${c.name}”?` : undefined,
                  )
                }
              />
              Team members can ask MAIA about this
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {c.contributors.map((p) => (
              <span key={p.member_id} className="flex items-center gap-1 rounded-full border border-white/15 px-2 py-0.5 text-xs">
                {p.name ?? p.member_id.slice(0, 8)}
                <button
                  type="button"
                  aria-label={`Remove ${p.name ?? 'contributor'}`}
                  onClick={() => act({ action: 'remove_contributor', collectionId: c.id, memberId: p.member_id }, `Stop ${p.name ?? 'this person'} contributing to “${c.name}”?`)}
                  className="text-white/40 hover:text-white"
                >
                  ×
                </button>
              </span>
            ))}
            <select
              value={pick[c.id] ?? ''}
              onChange={(e) => setPick((m) => ({ ...m, [c.id]: e.target.value }))}
              className="rounded-lg border border-white/15 bg-[#0d1117] px-2 py-1 text-xs text-white [color-scheme:dark]"
            >
              <option value="">Name a contributor…</option>
              {eligible
                .filter((p) => !c.contributors.some((x) => x.member_id === p.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name ?? p.id.slice(0, 8)}
                  </option>
                ))}
            </select>
            <button
              type="button"
              disabled={!pick[c.id]}
              onClick={() => act({ action: 'add_contributor', collectionId: c.id, memberId: pick[c.id] })}
              className="rounded-lg border border-white/15 px-2 py-1 text-xs disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void act({ action: 'create', name: name.trim() }).then(() => setName(''));
        }}
        className="flex gap-2"
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New collection name"
          className="flex-1 rounded-lg border border-white/15 bg-transparent px-3 py-1.5 text-sm"
        />
        <button type="submit" className="rounded-lg border border-white/15 px-3 py-1.5 text-sm hover:bg-white/5">
          Create
        </button>
      </form>
    </section>
  );
}
