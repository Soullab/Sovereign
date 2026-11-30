'use client';

/**
 * ADULTS-ONLY-01 · one-time 18+ confirmation screen.
 *
 * Founder rulings (in session, 2026-11-29): Soullab is for adults (18+); the
 * case-by-case path for minors is CLOSED for now; one single check before MAIA responds.
 * The server enforces it (lib/auth/adultStanding.ts on the MAIA chat routes). This
 * screen only lets a person record their confirmation before their first turn.
 *
 * Members: standing is read from and recorded on their verified row
 * (/api/members/attest-age). Guests: the confirmation is kept on this device
 * (localStorage + cookie) and sent with each request.
 *
 * Note: a recorded birth date under 18 cannot be confirmed past. That shows the
 * closed notice instead.
 */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '@/lib/http/apiBase';

const STORAGE_KEY = 'maia_adult_attested';
const COOKIE = 'maia_adult_attested';

type View = 'checking' | 'ask' | 'closed' | 'done';

function guestHasConfirmed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberGuestConfirmation() {
  try { localStorage.setItem(STORAGE_KEY, '1'); } catch { /* best-effort */ }
  try {
    document.cookie = `${COOKIE}=1; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  } catch { /* best-effort */ }
}

export default function AdultConfirmationGate() {
  const [view, setView] = useState<View>('checking');
  const [isMember, setIsMember] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/members/attest-age');
        if (cancelled) return;
        if (res.status === 401) {
          setIsMember(false);
          setView(guestHasConfirmed() ? 'done' : 'ask');
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        setIsMember(true);
        if (data?.standing === 'adult') setView('done');
        else if (data?.standing === 'minor') setView('closed');
        else setView('ask');
      } catch {
        if (!cancelled) setView(guestHasConfirmed() ? 'done' : 'ask');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function confirm() {
    if (!checked || busy) return;
    setBusy(true);
    setError('');
    try {
      if (isMember) {
        const res = await apiFetch('/api/members/attest-age', {
          method: 'POST',
          body: JSON.stringify({ confirmed: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 403 && data?.code === 'ADULTS_ONLY') { setView('closed'); return; }
        if (!res.ok) { setError('We could not save that just now. Please try again.'); return; }
      }
      rememberGuestConfirmation();
      setView('done');
    } finally {
      setBusy(false);
    }
  }

  if (view === 'checking' || view === 'done') return null;
  if (typeof document === 'undefined') return null;

  // Portalled to <body>. Walk finding (2026-11-29): mounted inside OracleConversation,
  // the overlay sat in a `relative z-10` stacking context, so its z-[200] was local and
  // the arrival greeting painted over it. The DOM held the screen but nobody could see it.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="adult-gate-title"
      data-testid="adult-confirmation-gate"
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 px-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0b1720] p-6 text-white shadow-xl">
        {view === 'closed' ? (
          <>
            <h2 id="adult-gate-title" className="text-lg font-medium">Soullab is for adults</h2>
            <p className="mt-3 text-sm text-white/75">
              Soullab is currently for people 18 and over, so MAIA isn&rsquo;t available on this account.
            </p>
            <p className="mt-3 text-sm text-white/75">
              If you need support right now, call or text <strong>988</strong> (U.S.), or text HOME to 741741.
            </p>
          </>
        ) : (
          <>
            <h2 id="adult-gate-title" className="text-lg font-medium">Before you talk with MAIA</h2>
            <p className="mt-3 text-sm text-white/75">
              Soullab is for adults 18 and over. MAIA is an AI companion, not a person.
            </p>
            <label className="mt-4 flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                data-testid="adult-confirmation-checkbox"
              />
              <span>I confirm that I am 18 or older.</span>
            </label>
            {error && <p className="mt-3 text-sm text-amber-300" role="alert">{error}</p>}
            <button
              type="button"
              onClick={confirm}
              disabled={!checked || busy}
              className="mt-5 w-full rounded-lg bg-amber-300/90 px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
            >
              {busy ? 'Saving…' : 'Continue'}
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
