'use client';

/**
 * Suggestions: ideas for new functions, changes or additions, visible to the whole workspace.
 * Only the founder sees the status selector. User text is rendered as React text only.
 */
import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';

const API = '/api/admin/marketing-roadmap';

const KINDS = [
  { id: 'function', label: 'New function' },
  { id: 'change', label: 'Change' },
  { id: 'addition', label: 'Addition' },
  { id: 'other', label: 'Other' },
] as const;
const STATUSES = [
  { id: 'open', label: 'Open' },
  { id: 'noted', label: 'Noted' },
  { id: 'planned', label: 'Planned' },
  { id: 'not_now', label: 'Not now' },
] as const;

type Item = { id: string; author: string; kind: string; body: string; status: string; createdAt: string };
type Payload = { suggestions: Item[]; isFounder: boolean; limits: { maxChars: number } };

const label = (list: ReadonlyArray<{ id: string; label: string }>, id: string) => list.find((x) => x.id === id)?.label ?? id;
const dateOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

export default function TeamSuggestions() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [isFounder, setIsFounder] = useState(false);
  const [max, setMax] = useState(2000);
  const [loadError, setLoadError] = useState('');
  const [kind, setKind] = useState<string>('function');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [statusError, setStatusError] = useState<{ id: string; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const res = await adminFetch(`${API}?view=suggestions`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as Payload;
      setItems(body.suggestions);
      setIsFounder(body.isFounder);
      if (body.limits?.maxChars) setMax(body.limits.maxChars);
    } catch {
      setLoadError('Suggestions are taking a moment to load.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const share = async () => {
    setSaving(true);
    setMessage('');
    try {
      const res = await adminFetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'suggest', kind, body: text }),
      });
      const body = (await res.json().catch(() => ({}))) as { suggestion?: Item; error?: string };
      if (res.ok && body.suggestion) {
        setText('');
        setLoadError('');
        setMessage('Shared. The team can see it now.');
        await load();
      } else {
        setMessage(body.error ?? 'Your suggestion could not be saved.');
      }
    } catch {
      setMessage('Your suggestion could not be saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    setStatusError(null);
    try {
      const res = await adminFetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status', id, status }),
      });
      const body = (await res.json().catch(() => ({}))) as { suggestion?: Item; error?: string };
      if (res.ok && body.suggestion) {
        const updated = body.suggestion;
        setItems((list) => (list ?? []).map((i) => (i.id === updated.id ? updated : i)));
      } else {
        setStatusError({ id, text: body.error ?? 'The status could not be saved.' });
      }
    } catch {
      setStatusError({ id, text: 'The status could not be saved. Check your connection and try again.' });
    }
  };

  return (
    <section aria-labelledby="team-suggestions-title" className="dtw-surface p-6">
      <h2 id="team-suggestions-title" className="dtw-serif text-[24px] leading-snug">Share a suggestion</h2>

      <form
        className="mt-5 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void share();
        }}
      >
        <label className="block">
          <span className="dtw-label">Kind</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="dtw-input mt-1 block">
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>{k.label}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="dtw-label">Your suggestion</span>
          <textarea
            value={text}
            maxLength={max}
            rows={4}
            onChange={(e) => setText(e.target.value)}
            className="dtw-input mt-1 block w-full"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving || text.trim().length === 0} className="dtw-pill dtw-pill-primary disabled:opacity-50">
            {saving ? 'Sharing…' : 'Share suggestion'}
          </button>
          <span className="dtw-muted text-[13px]">{text.length} / {max}</span>
          {message && <span role="status" className="dtw-soft text-[14px]">{message}</span>}
        </div>
      </form>

      <div className="mt-6">
        {loadError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="dtw-soft text-[15px]">{loadError}</p>
            <button type="button" onClick={() => void load()} className="dtw-pill">Try again</button>
          </div>
        ) : items === null ? (
          <p className="dtw-muted text-[15px]">Loading suggestions…</p>
        ) : items.length === 0 ? (
          <p className="dtw-muted text-[15px]">Be the first to share a suggestion.</p>
        ) : (
          <ul className="space-y-4">
            {items.map((s) => (
              <li key={s.id} className="dtw-line border-t pt-4">
                <div className="flex flex-wrap items-center gap-2 text-[14px]">
                  <span className="dtw-ink font-medium">{s.author}</span>
                  <span className="dtw-muted">· {label(KINDS, s.kind)}</span>
                  <span className="dtw-pill">{label(STATUSES, s.status)}</span>
                  <span className="dtw-muted">{dateOf(s.createdAt)}</span>
                  {isFounder && (
                    <select
                      aria-label={`Status for suggestion by ${s.author}`}
                      value={s.status}
                      onChange={(e) => void setStatus(s.id, e.target.value)}
                      className="dtw-input ml-auto"
                    >
                      {STATUSES.map((st) => (
                        <option key={st.id} value={st.id}>{st.label}</option>
                      ))}
                    </select>
                  )}
                </div>
                {statusError?.id === s.id && <p role="alert" className="dtw-soft mt-2 text-[14px]">{statusError.text}</p>}
                <p className="mt-2 whitespace-pre-wrap text-[15px]">{s.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
