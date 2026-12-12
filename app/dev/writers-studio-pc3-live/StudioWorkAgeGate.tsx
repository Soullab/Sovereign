'use client';

/**
 * The age question at the Work (founder ruling 2026-11-16, #1900):
 *   "if minors are using they must check off that they are under adult supervision." · "Yes, block under 13".
 *
 * #2309 asked at the program's door. A production walk the same day found an existing College Essay Work opening straight
 * into the Studio, with MAIA reading it and no attestation on record. This asks the same question, in the door's own words,
 * before any room of a Work whose RECORDED program requires it (the server decides `required` from the database).
 * The server enforces the same on every MAIA route (lib/studios/workAgeGate.ts); this is the member's way to say it.
 *
 * G-6b (founder rulings 2026-11-30, "Writing-only, opt-in later"): a supervised 13–17 member opens their Work with MAIA
 *    off, and a plain note says so; every MAIA route refuses them server-side (`maia_adults_only`).
 * ⛔ Under 13: turned away, nothing is sent or kept. ⛔ Anything unreadable: nothing opens, nothing is saved, try again.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { apiFetch } from '@/lib/http/apiBase';

type AgeState = 'checking' | 'ask' | 'teen' | 'under13' | 'ok' | 'writing_only' | 'error';

export default function StudioWorkAgeGate({ workId, manuscriptId = null, children }: { workId: string | null; manuscriptId?: string | null; children: ReactNode }) {
  // A room opens by ?work= or by ?m=<manuscript> (walk 2026-11-30, G-6b: the ?m= room skipped this screen). Work wins.
  const subject = workId ? `work=${encodeURIComponent(workId)}` : manuscriptId ? `manuscript=${encodeURIComponent(manuscriptId)}` : null;
  const [age, setAge] = useState<AgeState>(subject ? 'checking' : 'ok');
  const [supervised, setSupervised] = useState(false);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async (live: () => boolean) => {
    if (!subject) { setAge('ok'); return; }
    setAge('checking');
    try {
      const r = await apiFetch(`/api/sovereign/writers-studio/age-attestation?${subject}`, { method: 'GET' });
      const b = await r.json().catch(() => null) as { attested?: unknown; required?: unknown } | null;
      if (!live()) return;
      if (!r.ok || typeof b?.required !== 'boolean') { setAge('error'); return; }
      setAge(!b.required || b.attested === 'adult' ? 'ok' : b.attested === 'minor' ? 'writing_only' : 'ask');
    } catch { if (live()) setAge('error'); }
  }, [subject]);

  useEffect(() => {
    let live = true;
    void check(() => live);
    return () => { live = false; };
  }, [check]);

  const attest = async (band: 'adult' | 'minor') => {
    setBusy(true);
    try {
      const r = await apiFetch('/api/sovereign/writers-studio/age-attestation', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(band === 'adult' ? { band } : { band, supervised: true }),
      });
      setAge(!r.ok ? 'error' : band === 'adult' ? 'ok' : 'writing_only');
    } catch { setAge('error'); } finally { setBusy(false); }
  };

  if (age === 'ok') return <>{children}</>;
  if (age === 'writing_only') {
    return (
      <>
        {/* Its own colours: outside the door's .wsio styles the note inherited dark-on-dark (walk 2026-11-30). */}
        <p role="note" data-maia-off style={{ maxWidth: 720, margin: '8px auto', padding: '8px 14px', borderRadius: 8,
          background: '#f3efe6', color: '#2b2620', fontSize: 14, lineHeight: 1.4 }}>
          MAIA is for members 18 and over, so MAIA is off for you here. Your writing is yours to keep, copy or delete.
        </p>
        {children}
      </>
    );
  }
  return (
    <main className="wsio-age" data-work-age-gate={age} style={{ maxWidth: 560, margin: '64px auto', padding: '0 16px' }}>
      {age === 'checking' ? <p className="wsio-note" role="status">One moment…</p> : null}
      {age === 'ask' ? (
        <>
          <p className="wsio-maia wsio-small">Before we begin: how old are you?</p>
          <p className="wsio-note">This Studio is for students working on their own college essay.</p>
          <div className="wsio-row">
            <button type="button" className="fr-home-quiet" disabled={busy} onClick={() => void attest('adult')}>I’m 18 or older</button>
            <button type="button" className="fr-home-quiet" disabled={busy} onClick={() => setAge('teen')}>I’m 13 to 17</button>
            <button type="button" className="fr-home-quiet" disabled={busy} onClick={() => setAge('under13')}>I’m under 13</button>
          </div>
        </>
      ) : null}
      {age === 'teen' ? (
        <>
          <p className="wsio-maia wsio-small">You can write in this Studio with an adult’s supervision.</p>
          <p className="wsio-note">MAIA, the AI companion, is for members 18 and over, so MAIA will be off for you here.</p>
          <label className="wsio-check">
            <input type="checkbox" checked={supervised} onChange={(e) => setSupervised(e.target.checked)} data-age-supervised />
            <span>A parent, guardian or teacher is supervising my use of this Studio.</span>
          </label>
          <div className="wsio-row">
            <button type="button" className="fr-home-primary" disabled={!supervised || busy} onClick={() => void attest('minor')}>Continue</button>
            <button type="button" className="wsio-link" onClick={() => { setSupervised(false); setAge('ask'); }}>Back</button>
          </div>
        </>
      ) : null}
      {age === 'under13' ? (
        <>
          <p className="wsio-maia wsio-small">College Essay Studio is for students 13 and older.</p>
          <p className="wsio-note">Nothing about you has been saved. A parent or teacher can help you find other ways to work on your writing.</p>
          <button type="button" className="wsio-link" onClick={() => setAge('ask')}>Back</button>
        </>
      ) : null}
      {age === 'error' ? (
        <>
          <p className="p4r1-error" role="alert">This couldn’t be checked just now. Nothing was saved. Please try again in a moment.</p>
          <button type="button" className="wsio-link" onClick={() => void check(() => true)}>Try again</button>
        </>
      ) : null}
    </main>
  );
}
