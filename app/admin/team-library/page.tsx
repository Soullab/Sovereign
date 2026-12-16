'use client';

/**
 * Admin: Team Library, reading (WU-2, Soullab/Sovereign#2422).
 *
 * Founder ruling 2026-12-05, "Yes, read-only": the founder and admin support read here.
 * Each source opened is recorded as a read under the reader's own name.
 *
 * Founder ruling 2026-12-16, "Yes, build it": the founder alone sees "Add to the Library"
 * (shown when the server reports canImport; the server checks founder on every call).
 * Nothing here asks MAIA anything, and admin support still only reads.
 */

import { useEffect, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';
import AddToLibrary from './AddToLibrary';
import { LinkedPageFrame, LinkedPageLoading } from '@/components/admin/marketing/workspace/LinkedPageFrame';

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
  exploratory: { label: 'Exploratory', note: 'An exploration, not a decision.', cls: 'border-white/15 bg-white/[0.04] text-white/70' },
  historical: { label: 'Historical', note: 'A record of what was, kept for context.', cls: 'border-white/15 bg-white/[0.04] text-white/55' },
  superseded: { label: 'Superseded', note: 'Replaced by a later source.', cls: 'border-rose-400/30 bg-rose-400/10 text-rose-200' },
};

const ORDER: AuthorityState[] = ['foundational', 'current', 'working', 'exploratory', 'historical', 'superseded'];

function AuthorityPill({ state }: { state: AuthorityState }) {
  const a = AUTHORITY[state];
  return <span className={`rounded-full border px-2 py-0.5 text-xs ${a.cls}`}>{a.label}</span>;
}

function Reader({ id, onClose, titleOf }: { id: string; onClose: () => void; titleOf: (id: string) => string | undefined }) {
  const [state, setState] = useState<{ source: Source; passages: Passage[] } | null>(null);
  const [error, setError] = useState('');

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
    <article className="dtw-surface space-y-6 p-6 sm:p-8">
      <button type="button" onClick={onClose} className="text-xs text-white/50 hover:text-white">
        ← All sources
      </button>
      {error && <p className="text-sm text-rose-200">{error}</p>}
      {!state && !error && <p className="text-sm text-white/45">Opening…</p>}
      {state && (
        <>
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="dtw-serif text-[30px] font-light leading-tight">{state.source.title}</h2>
              <AuthorityPill state={state.source.authority_state} />
            </div>
            <p className="text-sm text-white/50">{AUTHORITY[state.source.authority_state].note}</p>
            {state.source.superseded_by_id && (
              <p className="text-sm text-rose-200">
                Replaced by: {titleOf(state.source.superseded_by_id) ?? 'a later source in this Library'}
              </p>
            )}
            {state.source.extraction_notice && <p className="text-sm text-amber-100">{state.source.extraction_notice}</p>}
          </header>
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

async function fetchSources(): Promise<{ sources: Source[]; canImport: boolean } | { error: string }> {
  try {
    const res = await adminFetch('/api/admin/team-library', { cache: 'no-store' });
    if (res.status === 404) return { error: 'The Team Library is not switched on yet.' };
    if (res.status === 401 || res.status === 403) {
      return { error: 'The Team Library is open to the founder and admin support. Sign in with your own account to read it.' };
    }
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { sources: Source[]; canImport?: unknown };
    return { sources: body.sources, canImport: body.canImport === true };
  } catch {
    return { error: 'The Team Library could not be loaded just now. Try Refresh.' };
  }
}

export default function TeamLibraryPage() {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [canImport, setCanImport] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let live = true;
    void fetchSources().then((result) => {
      if (!live) return;
      if ('sources' in result) {
        setSources(result.sources);
        setCanImport(result.canImport);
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

  const refresh = () => {
    setPhase('loading');
    setError('');
    setReload((n) => n + 1);
  };

  return (
    <LinkedPageFrame current="team-library" kicker="For reading · the founder adds and decides" title="Team Library" onRefresh={refresh}>
      <div className="space-y-8">
        {phase === 'loading' && !sources && <LinkedPageLoading text="Opening the Library" />}
        {phase === 'error' && <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>}

        {sources && open && <Reader id={open} onClose={() => setOpen(null)} titleOf={titleOf} />}

        {sources && !open && (
          <>
            <div className="space-y-3">
              <h2 className="dtw-serif text-[30px] font-light leading-tight sm:text-[34px]">What Soullab has written down</h2>
              <p className="max-w-3xl text-white/65">
                Each source carries its standing: what the founder has decided is foundational or current, and what is working,
                exploratory or historical. Read freely. Opening a source is noted under your name, so we know what is being used.
              </p>
            </div>
            {canImport && <AddToLibrary onAdded={() => setReload((n) => n + 1)} onBusyChange={setAdding} />}
            {sources.length === 0 && <p className="text-sm text-white/45">Nothing has been added yet.</p>}
            {grouped.map((g) => (
              <section key={g.state} className="space-y-3" aria-label={AUTHORITY[g.state].label}>
                <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-white/40">{AUTHORITY[g.state].label}</h3>
                <ul className="dtw-surface divide-y divide-white/5 overflow-hidden">
                  {g.items.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => setOpen(s.id)}
                        disabled={adding}
                        className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition hover:bg-white/[0.03] disabled:cursor-wait disabled:opacity-60"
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
    </LinkedPageFrame>
  );
}
