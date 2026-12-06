'use client';

/**
 * Creative Collections in the Creative Field (#2417 slice 2C).
 *
 * The experience is deliberately small: choose a collection, say whether anyone recognisable
 * appears, drop the files. Each file is sealed in this browser before it leaves (D1). The
 * collection then shows "Preserving…" until the vault and its backup both hold a verified copy,
 * and then a quiet "Preserved". Review copies appear when ready. No logs, no technical states.
 *
 * Renders nothing while Creative Collections is switched off (the API answers 404).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, FolderPlus, Loader2, Upload } from 'lucide-react';

import { adminFetch } from '@/lib/admin/adminFetch';
import { indexedDbResumeStore, uploadOriginal } from '@/lib/creativeCollections/uploadClient';

interface CollectionSummary {
  id: string;
  title: string;
  closed: boolean;
  total: number;
  preserved: number;
  preserving: number;
}
interface OriginalView {
  id: string;
  state: 'uploading' | 'preserving' | 'preserved' | 'needs attention';
  mine: boolean;
  review: 'image' | 'video' | null;
}
interface Detail {
  id: string;
  title: string;
  closed: boolean;
  waitingNotice: number;
  originals: OriginalView[];
}
interface Sending {
  key: string;
  label: string;
  sent: number;
  total: number;
  error?: string;
}

const BASE = '/api/admin/creative-field';

function ReviewThumb({ id, kind }: { id: string; kind: 'image' | 'video' }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let revoke: string | null = null;
    void adminFetch(`${BASE}/review/${id}`).then(async (r) => {
      if (!r.ok) return;
      revoke = URL.createObjectURL(await r.blob());
      setUrl(revoke);
    });
    return () => {
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [id]);
  if (!url) return <div className="aspect-[4/3] w-full rounded-lg bg-white/[0.04]" />;
  return kind === 'video' ? (
    <video src={url} className="aspect-[4/3] w-full rounded-lg object-cover" muted loop playsInline controls />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="aspect-[4/3] w-full rounded-lg object-cover" />
  );
}

export default function CollectionsPanel() {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [current, setCurrent] = useState<Detail | null>(null);
  const [people, setPeople] = useState<'none' | 'consented' | null>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const store = useRef(typeof window !== 'undefined' ? indexedDbResumeStore() : undefined);

  const loadList = useCallback(async () => {
    const r = await adminFetch(`${BASE}/collections`);
    if (r.status === 404) return setAvailable(false);
    if (!r.ok) return setAvailable(false);
    setAvailable(true);
    setCollections((await r.json()).collections);
  }, []);

  const open = useCallback(async (id: string) => {
    const r = await adminFetch(`${BASE}/collections/${id}`);
    if (r.ok) setCurrent(await r.json());
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Quiet refresh while anything is still being preserved.
  useEffect(() => {
    if (!current || !current.originals.some((o) => o.state !== 'preserved')) return;
    const t = setInterval(() => void open(current.id), 15000);
    return () => clearInterval(t);
  }, [current, open]);

  const create = async () => {
    const title = newTitle.trim();
    if (!title) return;
    const r = await adminFetch(`${BASE}/collections`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title }) });
    if (r.ok) {
      setNewTitle('');
      await loadList();
      await open((await r.json()).id);
    }
  };

  const send = async (files: FileList | File[]) => {
    if (!current || !people) return;
    setMessage(null);
    for (const file of Array.from(files)) {
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      setSending((s) => [...s.filter((x) => x.key !== key), { key, label: file.name, sent: 0, total: 1 }]);
      try {
        await uploadOriginal(file, current.id, people, {
          fetch: adminFetch,
          store: store.current,
          onProgress: (sent, total) => setSending((s) => s.map((x) => (x.key === key ? { ...x, sent, total } : x))),
        });
        setSending((s) => s.filter((x) => x.key !== key));
      } catch (e) {
        setSending((s) => s.map((x) => (x.key === key ? { ...x, error: `${(e as Error).message}. Drop it again to continue where it stopped.` } : x)));
      }
      await open(current.id);
    }
  };

  if (!available) return null;

  return (
    <section className="space-y-6" aria-label="Creative Collections">
      <div className="space-y-2">
        <h2 className="text-3xl font-semibold tracking-tight">Collections</h2>
        <p className="max-w-3xl text-white/65">
          Photographs, film, sound and artwork, kept in the studio vault. Each file is sealed on this computer before it leaves, and
          only the vault can open it.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {collections.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => void open(c.id)}
            className={`rounded-full border px-4 py-1.5 text-sm transition ${current?.id === c.id ? 'border-amber-300/60 bg-amber-300/10 text-amber-100' : 'border-white/15 text-white/70 hover:bg-white/5'}`}
          >
            {c.title}
            <span className="ml-2 text-white/40">{c.total}</span>
          </button>
        ))}
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="New collection"
            aria-label="New collection title"
            maxLength={120}
            className="rounded-full border border-white/10 bg-transparent px-4 py-1.5 text-sm text-white placeholder:text-white/35 focus:border-white/30 focus:outline-none"
          />
          {newTitle.trim() && (
            <button type="submit" className="rounded-full border border-white/15 p-2 text-white/70 hover:bg-white/5" aria-label="Create collection">
              <FolderPlus className="h-4 w-4" />
            </button>
          )}
        </form>
      </div>

      {current && (
        <div className="space-y-5">
          {current.waitingNotice > 0 && (
            <p className="text-sm text-amber-200/80">
              {current.waitingNotice === 1 ? 'One file has' : `${current.waitingNotice} files have`} been waiting for the vault for two days. They are
              safe where they are.
            </p>
          )}

          {!current.closed && (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void send(e.dataTransfer.files);
              }}
              className="rounded-2xl border border-dashed border-white/15 p-8 text-center"
            >
              {people === null ? (
                <fieldset className="space-y-3">
                  <legend className="mx-auto text-white/80">Is anyone recognisable in these?</legend>
                  <div className="flex justify-center gap-3">
                    <button type="button" onClick={() => setPeople('none')} className="rounded-full border border-white/15 px-4 py-1.5 text-sm text-white/80 hover:bg-white/5">
                      No one
                    </button>
                    <button type="button" onClick={() => setPeople('consented')} className="rounded-full border border-white/15 px-4 py-1.5 text-sm text-white/80 hover:bg-white/5">
                      Yes, and their consent is held
                    </button>
                  </div>
                </fieldset>
              ) : (
                <div className="space-y-3">
                  <Upload className="mx-auto h-6 w-6 text-white/40" />
                  <p className="text-white/75">Drop files here</p>
                  <button type="button" onClick={() => fileInput.current?.click()} className="text-sm text-amber-200/80 underline-offset-4 hover:underline">
                    or choose them
                  </button>
                  <input ref={fileInput} type="file" multiple hidden onChange={(e) => e.target.files && void send(e.target.files)} />
                  <button type="button" onClick={() => setPeople(null)} className="block w-full text-xs text-white/35 hover:text-white/60">
                    {people === 'none' ? 'No one recognisable' : 'Consent held for anyone recognisable'} · change
                  </button>
                </div>
              )}
            </div>
          )}

          {sending.length > 0 && (
            <ul className="space-y-2 text-sm">
              {sending.map((s) => (
                <li key={s.key} className="flex items-center gap-3 text-white/70">
                  {!s.error && <Loader2 className="h-4 w-4 animate-spin text-white/40" />}
                  <span className="truncate">{s.label}</span>
                  {s.error ? <span className="text-rose-200/80">{s.error}</span> : <span className="text-white/40">{Math.round((100 * s.sent) / Math.max(1, s.total))}%</span>}
                </li>
              ))}
            </ul>
          )}

          {message && <p className="text-sm text-white/60">{message}</p>}

          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {current.originals.map((o) => (
              <figure key={o.id} className="space-y-2">
                {o.review ? <ReviewThumb id={o.id} kind={o.review} /> : <div className="aspect-[4/3] w-full rounded-lg bg-white/[0.04]" />}
                <figcaption className="flex items-center gap-1.5 text-xs text-white/50">
                  {o.state === 'preserved' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-300/70" /> Preserved
                    </>
                  ) : o.state === 'needs attention' ? (
                    <span className="text-amber-200/80">Needs a second try</span>
                  ) : (
                    <>Preserving…</>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
