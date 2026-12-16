'use client';

/**
 * Earlier versions (founder direction 2026-12-15: "A writer must feel free to experiment without fear of losing their work").
 *
 * A quiet panel beside the page: the versions of this Work, newest first; read any one; keep the page as a version now; restore one.
 * It adds no new server power. It uses the existing, append-only revision contract:
 *   - Keep a version  → POST /draft/checkpoint (the page as it stands becomes a version)
 *   - Read            → GET  /draft/revisions/[n]
 *   - Restore         → the page is FIRST kept as a version (so nothing is lost), then POST /draft/revisions writes a NEW version
 *                       carrying the restored text. History is never rewritten; a restore is itself always recoverable.
 * Restore stops, changing nothing, if the page cannot first be kept. The writer's own act performs every step; MAIA never does.
 */
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { apiFetch } from '@/lib/http/apiBase';
import {
  checkpointServerDraft,
  loadRevisions,
  newIdempotencyKey,
  restoreRevision,
  type RevisionSummary,
} from '@/app/press/manuscript/workingDraftClient';

export type EarlierVersionsProps = {
  manuscriptId: string;
  /** Settle the writer's typing before anything is kept or restored; false = not safely settled, so nothing happens. */
  settle: () => Promise<boolean>;
  /** The draft revision the page stands on now. */
  currentRevision: () => number;
  /** After a restore: bring the restored text onto the page. */
  onRestored: () => void;
};

type Preview = { n: number; text: string } | null;

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
const words = (chars: number) => Math.max(1, Math.round(chars / 5.8));
/** The server's notes in the writer's words: "Restored from revision 2" becomes the date of that version. */
const noteFor = (note: string | null, rows: readonly RevisionSummary[] | null): string | null => {
  if (!note) return null;
  const m = /^Restored from revision (\d+)$/.exec(note);
  if (m) { const from = rows?.find((r) => r.revisionNumber === Number(m[1])); return from ? `Restored from ${when(from.createdAt)}` : 'Restored from an earlier version'; }
  if (/^Initialized verbatim from source$/i.test(note)) return 'As you first brought it in';
  return note;
};

const quiet: CSSProperties = { opacity: 0.68, fontSize: 13 };
const link: CSSProperties = { background: 'none', border: 0, padding: '10px 0', minHeight: 44, color: 'inherit', cursor: 'pointer',
  font: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3, textDecorationColor: 'rgba(243,237,228,0.3)' };

export function EarlierVersions(props: EarlierVersionsProps) {
  const [rows, setRows] = useState<RevisionSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<Preview>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<null | 'keep' | 'restore' | 'read'>(null);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const r = await loadRevisions(apiFetch, props.manuscriptId);
    if (r.kind !== 'ok') { setFailed(true); return; }
    setFailed(false);
    setRows([...r.revisions].sort((a, b) => b.revisionNumber - a.revisionNumber));
  }, [props.manuscriptId]);
  useEffect(() => { void refresh(); }, [refresh]);

  /** The page as it stands becomes a version. Returns false (and says so) if it could not be kept. */
  const keepPage = useCallback(async (): Promise<boolean> => {
    if (!(await props.settle())) { setNote('Your latest words are still saving. Nothing has changed; try again in a moment.'); return false; }
    const result = await checkpointServerDraft(apiFetch, props.manuscriptId, { baseRevisionId: props.currentRevision(), idempotencyKey: newIdempotencyKey() });
    if (result.kind !== 'ok') {
      setNote(result.kind === 'conflict' ? 'Your page changed elsewhere a moment ago. Nothing has changed; open this again to see the latest.' : 'Your page could not be kept as a version just now. Nothing has changed.');
      return false;
    }
    return true;
  }, [props]);

  const keepNow = async () => {
    setBusy('keep'); setNote(null);
    if (await keepPage()) { setNote('Your page is kept as a version.'); await refresh(); }
    setBusy(null);
  };

  const read = async (n: number) => {
    setBusy('read'); setConfirming(false); setNote(null);
    try {
      const res = await apiFetch(`/api/sovereign/manuscripts/${encodeURIComponent(props.manuscriptId)}/draft/revisions/${n}`);
      if (!res.ok) throw new Error('read');
      const body = await res.json() as { content?: unknown };
      setPreview({ n, text: typeof body.content === 'string' ? body.content : '' });
    } catch { setNote('That version could not be opened just now.'); }
    setBusy(null);
  };

  const restore = async () => {
    if (!preview) return;
    setBusy('restore'); setNote(null);
    /* The page first becomes a version, so returning to it is always one restore away. If that fails, nothing else happens. */
    if (!(await keepPage())) { setBusy(null); setConfirming(false); return; }
    const result = await restoreRevision(apiFetch, props.manuscriptId, preview.n, { baseRevisionId: await latestRevision(props.manuscriptId) ?? props.currentRevision(), idempotencyKey: newIdempotencyKey() });
    if (result.kind === 'ok') { props.onRestored(); return; }
    setNote(result.kind === 'refused'
      ? 'This version was saved before your Work was divided into sections, so it can be read here but not restored. Your page is kept as a version and is unchanged.'
      : 'That version could not be restored just now. Your page is kept as a version and is unchanged.');
    setBusy(null); setConfirming(false); await refresh();
  };

  if (preview) {
    const row = rows?.find((r) => r.revisionNumber === preview.n);
    return (
      <div data-earlier-version-preview={preview.n} style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
        <button type="button" style={link} data-earlier-versions-back onClick={() => { setPreview(null); setConfirming(false); }}>← All versions</button>
        <p style={{ ...quiet, margin: 0 }}>{row ? when(row.createdAt) : ''}{row && noteFor(row.note, rows) ? ` · ${noteFor(row.note, rows)}` : ''}</p>
        <div style={{ overflow: 'auto', maxHeight: '46vh', fontFamily: "var(--fr-serif, 'Iowan Old Style', Georgia, serif)", fontSize: 16, lineHeight: 1.6,
          padding: '4px 2px', borderTop: '1px solid rgba(243,237,228,0.08)', borderBottom: '1px solid rgba(243,237,228,0.08)' }}>
          {preview.text.split(/\n\s*\n+/).map((p, i) => <p key={i} style={{ margin: '0 0 0.9em' }}>{p}</p>)}
        </div>
        {row && !row.restorable ? (
          <p style={{ ...quiet, margin: 0 }}>This version was saved before your Work was divided into sections. You can read it here.</p>
        ) : confirming ? (
          <div data-earlier-version-confirm>
            <p style={{ margin: '0 0 4px' }}>Your page as it is now is kept as a version first, so you can always come back to it.</p>
            <button type="button" style={{ ...link, fontWeight: 600 }} disabled={busy !== null} data-earlier-version-restore-confirm onClick={() => void restore()}>
              {busy === 'restore' ? 'Restoring…' : 'Restore this version'}
            </button>{'  '}
            <button type="button" style={link} disabled={busy !== null} onClick={() => setConfirming(false)}>Not now</button>
          </div>
        ) : (
          <button type="button" style={link} data-earlier-version-restore onClick={() => setConfirming(true)}>Restore this version</button>
        )}
        {note ? <p role="status" style={{ ...quiet, margin: 0 }}>{note}</p> : null}
      </div>
    );
  }

  return (
    <div data-earlier-versions style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={{ ...quiet, margin: 0 }}>Every version of this Work is kept. Restoring one keeps your page as a version first.</p>
      <button type="button" style={link} disabled={busy !== null} data-earlier-versions-keep onClick={() => void keepNow()}>
        {busy === 'keep' ? 'Keeping…' : 'Keep my page as a version now'}
      </button>
      {note ? <p role="status" style={{ ...quiet, margin: 0 }}>{note}</p> : null}
      {failed ? <p style={quiet}>Your versions could not be listed just now. <button type="button" style={link} onClick={() => void refresh()}>Try again</button></p> : null}
      {rows === null && !failed ? <p style={quiet}>Opening your versions…</p> : null}
      {rows ? (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map((r, i) => (
            <li key={r.revisionNumber}>
              <button type="button" style={{ ...link, textDecoration: 'none', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '100%', textAlign: 'left' }}
                data-earlier-version={r.revisionNumber} disabled={busy !== null} onClick={() => void read(r.revisionNumber)}>
                <span>{when(r.createdAt)}{i === 0 ? ' · the latest' : ''}</span>
                <span style={quiet}>{noteFor(r.note, rows) ? `${noteFor(r.note, rows)} · ` : ''}about {words(r.contentChars).toLocaleString()} words</span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/** After the page is kept, the restore stands on that new version. */
async function latestRevision(manuscriptId: string): Promise<number | null> {
  try {
    const res = await apiFetch(`/api/writers-studio/rebuild/context?manuscriptId=${encodeURIComponent(manuscriptId)}`);
    if (!res.ok) return null;
    const body = await res.json() as { version?: unknown };
    return typeof body.version === 'number' ? body.version : null;
  } catch { return null; }
}
