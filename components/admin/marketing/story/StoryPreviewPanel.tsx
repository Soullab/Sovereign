'use client';

/**
 * Creative Field · private previews (founder ruling D1, #2422, 2026-12-06).
 *
 * Opens a draft marketing composition for the internal team. The draft is fetched only
 * when someone asks for it, from the role-checked Creative Field route, and is never
 * cached or stored here. The frame widths let the team see the phone, tablet and desktop
 * reading of the same page. Nothing here edits, publishes, tracks or sends.
 */
import { useCallback, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';
import type { StoryPreview as StoryPreviewPayload } from '@/lib/marketing/unfoldingStory/types';
import StoryPreview from './StoryPreview';

const FRAMES = [
  { id: 'phone', label: 'Phone · 390', width: 390 },
  { id: 'tablet', label: 'Tablet · 768', width: 768 },
  { id: 'desktop', label: 'Desktop · 1440', width: 1440 },
] as const;

type FrameId = (typeof FRAMES)[number]['id'];

export default function StoryPreviewPanel() {
  const [preview, setPreview] = useState<StoryPreviewPayload | null>(null);
  const [phase, setPhase] = useState<'closed' | 'loading' | 'open' | 'error'>('closed');
  const [error, setError] = useState('');
  const [frame, setFrame] = useState<FrameId>('desktop');

  const open = useCallback(async () => {
    setPhase('loading');
    setError('');
    try {
      const res = await adminFetch('/api/admin/creative-field?preview=unfolding-story', { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        setError('Previews are for the internal team. Sign in with your own founder, CTO or operations account.');
        setPhase('error');
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { preview: StoryPreviewPayload };
      setPreview(body.preview);
      setPhase('open');
    } catch {
      setError('The preview could not be opened just now. Try again.');
      setPhase('error');
    }
  }, []);

  const close = useCallback(() => {
    setPreview(null);
    setPhase('closed');
  }, []);

  const width = FRAMES.find((f) => f.id === frame)?.width ?? 1440;

  return (
    <section className="space-y-4" aria-labelledby="private-previews-heading">
      <div className="space-y-2">
        <h2 id="private-previews-heading" className="text-2xl font-semibold tracking-tight">Private previews</h2>
        <p className="max-w-3xl text-sm text-white/60">
          Draft marketing experiences, for the internal team to walk and refine before anything is published.
          Nothing here is public, indexed, tracked or sent.
        </p>
      </div>

      <article className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-white/40">
              Writer&apos;s Studio · working composition · eight chapters
            </div>
            <h3 className="mt-1 text-lg font-semibold">The Unfolding Story</h3>
            <p className="text-sm text-white/60">The first experiential expression of The Writing Life. Open to creative direction.</p>
          </div>
          {phase === 'open' ? (
            <button
              type="button"
              onClick={close}
              className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              Close preview
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void open()}
              disabled={phase === 'loading'}
              className="rounded-lg border border-teal-400/30 bg-teal-400/10 px-3 py-2 text-xs text-teal-100 transition hover:bg-teal-400/20 disabled:opacity-50"
            >
              {phase === 'loading' ? 'Opening…' : 'Open preview'}
            </button>
          )}
        </header>

        {phase === 'error' && (
          <p className="rounded-lg border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>
        )}

        {phase === 'open' && preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Preview width">
              {FRAMES.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={frame === f.id}
                  onClick={() => setFrame(f.id)}
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    frame === f.id
                      ? 'border-teal-400/40 bg-teal-400/15 text-teal-100'
                      : 'border-white/15 bg-white/[0.04] text-white/60 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              <span className="text-xs text-white/40">Each chapter shows its claim label. Studio scenes are illustrations.</span>
            </div>
            <div className="overflow-x-auto rounded-lg border border-white/10 bg-black/30 p-3">
              <div style={{ width }} className="mx-auto">
                <StoryPreview preview={preview} />
              </div>
            </div>
          </div>
        )}
      </article>
    </section>
  );
}
