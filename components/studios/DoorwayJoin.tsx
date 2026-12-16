'use client';

/**
 * A Studio's own front door: invitation sign-up (STUDIO-A-LA-CARTE-01 Phase 3).
 *
 * Founder rulings: R1/R2 2026-11-12; invitation-gated 2026-11-13; carries Soullab branding (endorsed, "by Soullab")
 * 2026-11-13. MAIA is not offered here: at a Studio door MAIA stays off until the person connects to Soullab.
 *
 * This door does not create accounts. An account is made once, by signing in with an emailed code; a valid
 * invitation is then redeemed for the signed-in member. Without a session the person is sent to sign in by
 * emailed code and returns here.
 *
 * Copy states facts only (MARKETING_CLAIM_DISCIPLINE): it promises no access the Studio's own gate has not granted.
 */
import { useState } from 'react';
import type { DoorwayId } from '@/lib/studios/doorways';

export function DoorwayJoin({
  studio,
  studioName,
  selectedPath,
  returnPath,
}: {
  studio: DoorwayId;
  studioName: string;
  selectedPath: string | null;
  returnPath: string;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const signInHref = `/signin?next=${encodeURIComponent(returnPath)}`;

  async function checkCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSignIn(false);
    setBusy(true);
    try {
      const res = await fetch('/api/doorway/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studio, code }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.valid === true) { await redeem(); return; }
      else if (res.ok && body.reason === 'used') {
        // The code made an account already. Point to sign-in; never say whose.
        setError('This invitation has already been used. If you used it, sign in with the email and password you chose.');
        setSignIn(true);
      } else if (res.ok && body.reason === 'expired') {
        setError('This invitation has expired. Ask the person who invited you for a new one.');
      } else if (res.ok) setError('That code doesn’t open this door. Check it with the person who invited you.');
      else setError('Something went wrong on our side. Please try again.');
    } catch {
      setError('Something went wrong on our side. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function redeem() {
    setBusy(true);
    try {
      const res = await fetch('/api/doorway/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studio, code, path: selectedPath }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401 && body.code === 'SIGN_IN_REQUIRED') {
        const here = window.location.pathname + window.location.search;
        window.location.assign(`/signin?method=code&next=${encodeURIComponent(here)}`);
        return;
      }
      if (res.ok && body.success) {
        window.location.assign(body.next || returnPath);
        return;
      }
      setError(typeof body.error === 'string' ? body.error : 'Something went wrong on our side. Please try again.');
    } catch {
      setError('Something went wrong on our side. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const field = 'w-full rounded-lg border border-slate-700/60 bg-black/20 px-4 py-3 text-slate-100 text-sm font-light placeholder:text-slate-600 focus:outline-none focus:border-amber-300/50';
  const button = 'w-full rounded-full border border-amber-300/40 px-4 py-3 text-sm font-light text-amber-100 transition-colors hover:bg-amber-300/10 disabled:opacity-50';

  return (
    <main className="relative min-h-screen bg-[#1A1513]">
      <div className="relative max-w-md mx-auto px-4 py-14">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_40%_at_50%_10%,rgba(196,164,110,0.10),transparent_70%)]" />
        <header className="relative flex flex-col items-center text-center space-y-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/Soullablogo.png" alt="Soullab" className="h-10 w-auto opacity-90" />
          <h1 className="text-slate-100 text-2xl font-extralight tracking-wide">{studioName}</h1>
          <p className="text-xs uppercase tracking-[0.45em] text-amber-200/60">by Soullab</p>
          <p className="text-slate-400 text-sm font-light leading-relaxed max-w-sm">
            This door opens with an invitation code.
          </p>
        </header>

        <form onSubmit={checkCode} className="relative mt-10 space-y-4">
          <label className="block text-slate-400 text-xs font-light" htmlFor="doorway-code">Invitation code</label>
          <input id="doorway-code" className={field} value={code} onChange={(e) => setCode(e.target.value)}
            autoComplete="off" autoCapitalize="characters" spellCheck={false} required />
          {error && (
            <p className="text-red-400 text-sm font-light" role="alert">
              {error}{' '}
              {signIn && <a className="underline text-amber-200/80" href={signInHref} data-doorway-used-signin>Sign in</a>}
            </p>
          )}
          <button type="submit" className={button} disabled={busy || code.trim().length < 6}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </form>

        <p className="relative mt-8 text-center text-slate-500 text-xs font-light">
          Already have a Soullab account? <a className="underline text-slate-300" href={signInHref}>Sign in</a>
        </p>
      </div>
    </main>
  );
}
