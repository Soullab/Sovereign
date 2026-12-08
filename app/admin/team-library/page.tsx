'use client';

/**
 * Admin: Team Library, reading (WU-2, Soullab/Sovereign#2422).
 *
 * Founder ruling 2026-12-05, "Yes, read-only": the founder and admin support read here.
 * Each source opened is recorded as a read under the reader's own name.
 *
 * Pilot (MKA-10, founder rulings 2026-12-07): the founder, and contributors the founder has
 * named for a collection (F-A), add files here; images arrive as clean review copies with
 * the contributor's words (F-B); anyone can search; contributors withdraw what they added;
 * the founder sees duplicate suggestions (D2) and manages collections (F-A, F-C). Nothing on
 * this page asks MAIA anything.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, BookOpen, Map as MapIcon, RefreshCw } from 'lucide-react';
import { adminFetch } from '@/lib/admin/adminFetch';
import { AddPanel, CollectionsPanel, SearchPanel, SuggestionsPanel, type Collection } from './PilotPanels';

type AuthorityState = 'foundational' | 'current' | 'working' | 'exploratory' | 'historical' | 'superseded';

interface Source {
  id: string;
  title: string;
  original_filename: string;
  extraction_status: 'pending' | 'extracted' | 'failed' | 'unsupported';
  extraction_notice: string | null;
  authority_state: AuthorityState;
  superseded_by_id: string | null;
  created_at: string;
  chunk_count?: number;
  uploaded_by?: string;
  kind?: 'document' | 'image_review_copy';
  description?: string | null;
  injection_flags?: string[];
  injection_cleared_at?: string | null;
}

interface Viewer {
  canImport: boolean;
  contributeTo: string[];
  viewerId: string;
}

interface Passage {
  index: number;
  anchor: string | null;
  content: string;
}

const AUTHORITY: Record<AuthorityState, { label: string; note: string; cls: string }> = {
  foundational: { label: 'Foundational', note: 'Decided by the founder as foundational.', cls: 'border-teal-400/30 bg-teal-400/10 text-teal-200' },
  current: { label: 'Current', note: 'Decided by the founder as current.', cls: 'border-sky-400/30 bg-sky-400/10 text-sky-200' },
  working: { label: 'Working', note: 'Working material, not a decision.', cls: 'border-white/15 bg-white/[0.04] text-white/70' },
  exploratory: { label: 'Exploratory', note: 'An exploration, not a decision.', cls: 'border-amber-400/30 bg-amber-400/10 text-amber-100' },
  historical: { label: 'Historical', note: 'A record of what was, kept for context.', cls: 'border-white/15 bg-white/[0.04] text-white/55' },
  superseded: { label: 'Superseded', note: 'Replaced by a later source.', cls: 'border-rose-400/30 bg-rose-400/10 text-rose-200' },
};

const ORDER: AuthorityState[] = ['foundational', 'current', 'working', 'exploratory', 'historical', 'superseded'];

function AuthorityPill({ state }: { state: AuthorityState }) {
  const a = AUTHORITY[state];
  return <span className={`rounded-full border px-2 py-0.5 text-xs ${a.cls}`}>{a.label}</span>;
}

function Reader({
  id, onClose, titleOf, viewer, onChanged,
}: {
  id: string;
  onClose: () => void;
  titleOf: (id: string) => string | undefined;
  viewer: Viewer | null;
  onChanged: () => void;
}) {
  const [state, setState] = useState<{ source: Source; passages: Passage[] } | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const withdraw = async () => {
    if (!state || !window.confirm(`Withdraw “${state.source.title}”? It leaves the Library, and everything made from it is removed.`)) return;
    const res = await adminFetch(`/api/admin/team-library/${id}`, { method: 'DELETE' });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) {
      onChanged();
      onClose();
    } else setNote(body.error ?? 'That did not work just now.');
  };

  const clearFlags = async () => {
    if (!window.confirm('You have read this source and are content for MAIA to read it as material?')) return;
    const res = await adminFetch(`/api/admin/team-library/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clear_injection: true }),
    });
    if (res.ok) setState((s) => (s ? { ...s, source: { ...s.source, injection_cleared_at: new Date().toISOString() } } : s));
    else setNote('That did not work just now.');
  };

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await adminFetch(`/api/admin/team-library/${id}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { source: Source; passages: Passage[] };
        if (live) setState(body);
      } catch {
        if (live) setError('This source could not be opened just now.');
      }
    })();
    return () => {
      live = false;
    };
  }, [id]);

  return (
    <article className="space-y-6 rounded-xl border border-white/10 bg-white/[0.02] p-6">
      <button type="button" onClick={onClose} className="text-xs text-white/50 hover:text-white">
        ← All sources
      </button>
      {error && <p className="text-sm text-rose-200">{error}</p>}
      {!state && !error && <p className="text-sm text-white/45">Opening…</p>}
      {state && (
        <>
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-2xl font-semibold tracking-tight">{state.source.title}</h2>
              <AuthorityPill state={state.source.authority_state} />
            </div>
            <p className="text-sm text-white/50">{AUTHORITY[state.source.authority_state].note}</p>
            {state.source.superseded_by_id && (
              <p className="text-sm text-rose-200">
                Replaced by: {titleOf(state.source.superseded_by_id) ?? 'a later source in this Library'}
              </p>
            )}
            {state.source.extraction_notice && <p className="text-sm text-amber-100">{state.source.extraction_notice}</p>}
            {(state.source.injection_flags?.length ?? 0) > 0 && !state.source.injection_cleared_at && (
              <p className="text-sm text-amber-100">
                This text contains wording shaped like instructions, so MAIA will not read it until the founder has looked at it.
                {viewer?.canImport && (
                  <button type="button" onClick={clearFlags} className="ml-2 underline">
                    I have looked; MAIA may read it
                  </button>
                )}
              </p>
            )}
            {viewer && (viewer.canImport || state.source.uploaded_by === viewer.viewerId) && (
              <button type="button" onClick={withdraw} className="text-xs text-rose-200 underline">
                Withdraw this from the Library
              </button>
            )}
            {note && <p className="text-sm text-rose-200">{note}</p>}
          </header>
          {state.source.kind === 'image_review_copy' && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/admin/team-library/${id}/image`}
              alt={state.source.description ?? state.source.title}
              className="max-h-[70vh] max-w-full rounded-lg border border-white/10"
            />
          )}
          {state.passages.length === 0 ? (
            <p className="text-sm text-white/45">No text could be taken from this file.</p>
          ) : (
            <div className="max-w-3xl space-y-4 text-[15px] leading-relaxed text-white/80">
              {state.passages.map((p) => (
                <section key={p.index}>
                  {p.anchor && <div className="mb-1 font-mono text-[11px] text-white/35">{p.anchor}</div>}
                  <p className="whitespace-pre-wrap">{p.content}</p>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </article>
  );
}

async function fetchSources(): Promise<{ sources: Source[]; viewer: Viewer } | { error: string }> {
  try {
    const res = await adminFetch('/api/admin/team-library', { cache: 'no-store' });
    if (res.status === 404) return { error: 'The Team Library is not switched on yet.' };
    if (res.status === 401 || res.status === 403) {
      return { error: 'The Team Library is open to the founder and admin support. Sign in with your own account to read it.' };
    }
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { sources: Source[] } & Partial<Viewer>;
    return {
      sources: body.sources,
      viewer: { canImport: !!body.canImport, contributeTo: body.contributeTo ?? [], viewerId: body.viewerId ?? '' },
    };
  } catch {
    return { error: 'The Team Library could not be loaded just now. Try Refresh.' };
  }
}

export default function TeamLibraryPage() {
  const router = useRouter();
  const [sources, setSources] = useState<Source[] | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [eligible, setEligible] = useState<Array<{ id: string; name: string | null }>>([]);
  const refresh = () => setReload((n) => n + 1);

  useEffect(() => {
    let live = true;
    void adminFetch('/api/admin/team-library/collections', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { collections: [] }))
      .then((b: { collections: Collection[]; eligibleContributors?: Array<{ id: string; name: string | null }> }) => {
        if (!live) return;
        setCollections(b.collections ?? []);
        setEligible(b.eligibleContributors ?? []);
      })
      .catch(() => undefined);
    void fetchSources().then((result) => {
      if (!live) return;
      if ('sources' in result) {
        setSources(result.sources);
        setViewer(result.viewer);
        setPhase('ready');
      } else {
        setError(result.error);
        setPhase('error');
      }
    });
    return () => {
      live = false;
    };
  }, [reload]);

  const titleOf = (id: string) => sources?.find((s) => s.id === id)?.title;
  const grouped = ORDER.map((state) => ({ state, items: (sources ?? []).filter((s) => s.authority_state === state) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <main className="min-h-screen bg-[#0d1117] text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0d1117]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label="Back to the marketing roadmap"
              onClick={() => router.push('/admin/marketing-roadmap')}
              className="rounded-lg p-2 text-white/50 transition hover:bg-white/5 hover:text-white"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <BookOpen className="h-5 w-5 text-teal-300" />
                <h1 className="text-lg font-semibold tracking-tight">Team Library</h1>
              </div>
              <p className="mt-0.5 text-xs text-white/40">Shared reading · the founder decides what counts</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => router.push('/admin/marketing-roadmap')}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <MapIcon className="h-3.5 w-3.5" />
              Marketing Roadmap
            </button>
            <button
              type="button"
              onClick={() => {
                setPhase('loading');
                setError('');
                setReload((n) => n + 1);
              }}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-8 px-6 py-10">
        {phase === 'loading' && !sources && <p className="text-sm text-white/45">Opening the Library…</p>}
        {phase === 'error' && <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>}

        {sources && open && <Reader id={open} onClose={() => setOpen(null)} titleOf={titleOf} viewer={viewer} onChanged={refresh} />}

        {sources && !open && (
          <>
            <div className="space-y-3">
              <h2 className="text-3xl font-semibold tracking-tight">What Soullab has written down</h2>
              <p className="max-w-3xl text-white/65">
                Each source carries its standing: what the founder has decided is foundational or current, and what is working,
                exploratory or historical. Read freely. Opening a source is noted under your name, so we know what is being used.
              </p>
            </div>
            {viewer && (
              <AddPanel isFounder={viewer.canImport} collections={collections} contributeTo={viewer.contributeTo} onAdded={refresh} />
            )}
            <SearchPanel onOpen={setOpen} />
            {viewer?.canImport && <SuggestionsPanel onChanged={refresh} version={reload} />}
            {viewer?.canImport && <CollectionsPanel collections={collections} eligible={eligible} onChanged={refresh} />}
            {sources.length === 0 && <p className="text-sm text-white/45">Nothing has been added yet.</p>}
            {grouped.map((g) => (
              <section key={g.state} className="space-y-3" aria-label={AUTHORITY[g.state].label}>
                <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-white/40">{AUTHORITY[g.state].label}</h3>
                <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
                  {g.items.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => setOpen(s.id)}
                        className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition hover:bg-white/[0.03]"
                      >
                        <span>
                          <span className="block text-white/90">{s.title}</span>
                          <span className="text-xs text-white/40">{s.original_filename}</span>
                        </span>
                        <AuthorityPill state={s.authority_state} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
    </main>
  );
}
