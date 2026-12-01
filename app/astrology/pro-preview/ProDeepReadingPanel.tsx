'use client';

/**
 * A deep reading of the open chart by MAIA (founder request 2026-11-07, after
 * an outside analysis showed the depth astrologers need): the natal chart and
 * its patterns, transits on a chosen date, the Four Pillars and the traditional
 * Maya count, drawn together, with what the astrologer knows of the person's
 * life as optional context. The life context is sent only with this reading
 * and never stored; MAIA never treats the chart as cause or prediction of it.
 */
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/http/apiBase';
import { LIFE_CONTEXT_MAX } from '@/lib/astrology/proAskMaiaSections';
import { usePanelState } from './panelMemory';
import { deepSubjectKey, latestKeptReading } from './studioActions';
import styles from './pro-ask-maia.module.css';

export default function ProDeepReadingPanel({ subject, houseSystem, readsWhose }: {
  subject: string; houseSystem: string;
  /** "Tim's chart", "your chart" — said before anything is sent. */
  readsWhose: string;
}) {
  const key = `deep.${subject}`;
  const [open, setOpen] = usePanelState(`${key}.open`, false);
  const [onDate, setOnDate] = usePanelState(`${key}.date`, '');
  const [pillars, setPillars] = usePanelState(`${key}.pillars`, true);
  const [direction, setDirection] = usePanelState<'forward' | 'backward' | null>(`${key}.direction`, null);
  const [maya, setMaya] = usePanelState(`${key}.maya`, true);
  const [progressions, setProgressions] = usePanelState(`${key}.progressions`, true);
  const [since, setSince] = usePanelState(`${key}.since`, '');
  const [life, setLife] = usePanelState(`${key}.life`, '');
  const [focus, setFocus] = usePanelState(`${key}.focus`, 'Write a full reading.');
  const [reading, setReading] = usePanelState<string | null>(`${key}.reading`, null);
  const [status, setStatus] = useState<'idle' | 'writing'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The kept reading: stored with this chart by the server (a thread under the deep subject key).
  const subjectKey = deepSubjectKey(subject);
  const [threadId, setThreadId] = usePanelState<string | null>(`${key}.threadId`, null);
  // When this visit wrote the reading. A reading brought back from storage carries no date: the store does not return one.
  const [writtenAt, setWrittenAt] = usePanelState<string | null>(`${key}.writtenAt`, null);
  const [kept, setKept] = usePanelState<boolean | null>(`${key}.kept`, null);
  const [deleting, setDeleting] = useState(false);
  const [keep, setKeep] = usePanelState(`${key}.keep`, true);
  // Set once a write has begun: a slower resume result must not overwrite it.
  const writeStarted = useRef(false);

  // On return, bring back the latest kept deep reading for this chart.
  useEffect(() => {
    if (reading) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch(`/api/astrology/pro/conversation?subjectKey=${encodeURIComponent(subjectKey)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const found = latestKeptReading(await res.json().catch(() => null));
        if (cancelled || !found || writeStarted.current) return;
        setReading((current) => current ?? found.text);
        setThreadId(found.threadId);
        setKept(true);
      } catch { /* bringing it back is best effort */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectKey]);

  async function deleteKept() {
    if (!threadId || deleting) return;
    if (typeof window !== 'undefined' && !window.confirm('Delete the reading kept with this chart? This cannot be undone.')) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/astrology/pro/conversation', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ threadId, keep: false }),
      });
      if (!res.ok && res.status !== 404) { setError('Could not delete the kept reading just now. Please try again.'); return; }
      setThreadId(null); setKept(null); setWrittenAt(null); setReading(null);
    } catch {
      setError('Could not delete the kept reading just now. Please try again.');
    } finally {
      setDeleting(false);
    }
  }

  async function write() {
    if (status === 'writing' || !focus.trim()) return;
    writeStarted.current = true;
    setStatus('writing');
    setError(null);
    try {
      const include = [...(pillars ? ['four-pillars'] : []), ...(maya ? ['maya'] : []), ...(progressions ? ['progressions'] : [])];
      const reply = await apiFetch('/api/astrology/pro/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({
          section: 'deep', subject, houseSystem, include, question: focus.trim(),
          keep,
          ...(keep ? { subjectKey, ...(threadId ? { threadId } : {}) } : {}),
          ...(onDate ? { at: `${onDate}T12:00:00` } : {}),
          ...(progressions && since ? { from: `${since}T12:00:00` } : {}),
          ...(pillars && direction ? { direction } : {}),
          ...(life.trim() ? { lifeContext: life.trim() } : {}),
        }),
      });
      const body = await reply.json().catch(() => ({}));
      if (!reply.ok || typeof body?.answer !== 'string') {
        setError(body?.error === 'slow_down' ? 'Please wait a minute and try again.' : 'MAIA could not write the reading just now. Please try again.');
        return;
      }
      setReading(body.answer);
      setWrittenAt(new Date().toISOString());
      setCopied(false);
      if (body.kept === true && typeof body.threadId === 'string') { setThreadId(body.threadId); setKept(true); }
      else { setKept(false); setThreadId(null); }
    } catch {
      setError('MAIA could not write the reading just now. Please try again.');
    } finally {
      setStatus('idle');
    }
  }

  async function copy() {
    if (!reading) return;
    try { await navigator.clipboard.writeText(reading); setCopied(true); } catch { /* the text stays selectable */ }
  }

  if (!open) {
    return (
      <div className={styles.closed}>
        <button type="button" onClick={() => setOpen(true)}>Deep reading by MAIA</button>
      </div>
    );
  }
  const writing = status === 'writing';
  return (
    <div className={styles.panel} role="group" aria-label="Deep reading by MAIA">
      <div className={styles.head}>
        <strong>Deep reading by MAIA</strong>
        <button type="button" onClick={() => setOpen(false)}>Close</button>
      </div>
      <p className={styles.note}>
        MAIA will read {readsWhose}: its positions, aspects and patterns, and what you include below. Only calculated facts
        are sent, not names or birth details, unless you write them in the life notes. The reading is kept with this chart so you can
        come back to it; you can delete it here at any time. Your life notes are not stored, though the reading may refer to them.
        MAIA is an AI, not the astrologer, and treats the chart as symbolic language, never as cause or prediction.
      </p>
      <div className={styles.deepOptions}>
        <label className={styles.dateField}>Transits on (optional)
          <input type="date" value={onDate} onChange={(e) => setOnDate(e.target.value)} disabled={writing} />
        </label>
        <label><input type="checkbox" checked={pillars} onChange={(e) => setPillars(e.target.checked)} disabled={writing} /> Four Pillars</label>
        {pillars && (
          <span className={styles.inline} role="radiogroup" aria-label="Luck pillar direction">
            Luck pillars:
            {(['forward', 'backward'] as const).map((d) => (
              <label key={d}><input type="radio" name={`${key}-direction`} checked={direction === d} onChange={() => setDirection(d)} disabled={writing} /> {d}</label>
            ))}
            <label><input type="radio" name={`${key}-direction`} checked={direction === null} onChange={() => setDirection(null)} disabled={writing} /> leave out</label>
          </span>
        )}
        <label><input type="checkbox" checked={maya} onChange={(e) => setMaya(e.target.checked)} disabled={writing} /> Traditional Maya count</label>
        <label><input type="checkbox" checked={progressions} onChange={(e) => setProgressions(e.target.checked)} disabled={writing} /> Progressions and solar arcs</label>
        {progressions && (
          <label className={styles.dateField}>over a period since (optional)
            <input type="date" value={since} onChange={(e) => setSince(e.target.value)} disabled={writing} />
          </label>
        )}
      </div>
      <label className={styles.block}>What you know of their life (optional)
        <textarea value={life} onChange={(e) => setLife(e.target.value)} rows={4} maxLength={LIFE_CONTEXT_MAX} disabled={writing}
          placeholder="e.g. their work and interests, the people close to them, major events you know of" />
        <small className={styles.note}>Sent only with this reading and never stored. Please avoid full names. MAIA will not link it causally to the chart or diagnose.</small>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} disabled={writing} />
        Keep this reading with the chart
      </label>
      <label className={styles.block}>Focus
        <input value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={600} disabled={writing} />
      </label>
      {error && <p role="alert" className={styles.alert}>{error}</p>}
      <div className={styles.actions}>
        <button type="button" onClick={() => void write()} disabled={writing || !focus.trim()}>
          {writing ? 'MAIA is writing… about a minute' : reading ? 'Write it again' : 'Write the reading'}
        </button>
        {reading && <button type="button" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</button>}
        {reading && !threadId && <button type="button" onClick={() => { setReading(null); setWrittenAt(null); setKept(null); }}>Clear</button>}
        {threadId && <button type="button" onClick={() => void deleteKept()} disabled={deleting || writing}>{deleting ? 'Deleting…' : 'Delete kept reading'}</button>}
      </div>
      {reading && (
        <p className={styles.provenance} role="status">
          {kept === false
            ? (keep
              ? 'Not kept — this reading could not be saved just now. Copy it if you want to keep it.'
              : 'Not kept — this reading ends when you leave. Copy it if you want to keep it.')
            : kept
              ? `Kept with this chart${writtenAt ? `, written ${new Date(writtenAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}. Delete it any time with “Delete kept reading”.`
              : null}
        </p>
      )}
      {reading && <div className={styles.reading}>{reading}</div>}
    </div>
  );
}
