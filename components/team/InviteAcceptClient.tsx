'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { inviteSigninHref } from '@/lib/team/inviteAccess';

interface InviteAcceptClientProps {
  token: string;
  /** Already masked on the server (k***@example.invalid). The full address never reaches the browser. */
  maskedEmail: string;
  inviterName: string;
  message: string | null;
  currentMemberId: string | null;
  /** True only when the signed-in member's email is the invited address (decided on the server). */
  signedInMatchesInvite: boolean;
}

export function InviteAcceptClient({
  token,
  maskedEmail,
  inviterName,
  message,
  currentMemberId,
  signedInMatchesInvite,
}: InviteAcceptClientProps) {
  const router = useRouter();
  const [status, setStatus] = useState<'idle' | 'accepting' | 'done' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const masked = maskedEmail;

  const accept = async () => {
    setStatus('accepting');
    setErrorMsg('');
    try {
      const res = await fetch(`/api/team/invite/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        setStatus('done');
        setTimeout(() => router.push('/team'), 1500);
      } else {
        const d = await res.json().catch(() => ({}));
        setErrorMsg(d.error ?? 'Failed to accept invite');
        setStatus('error');
      }
    } catch {
      setErrorMsg('Network error — please try again');
      setStatus('error');
    }
  };

  const signOut = async () => {
    setStatus('accepting');
    setErrorMsg('');
    try {
      await fetch('/api/members/signout', { method: 'POST' });
      window.location.reload();
    } catch {
      setErrorMsg('Could not sign you out — please try again');
      setStatus('error');
    }
  };

  if (status === 'done') {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto">
            <svg className="w-6 h-6 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h1 className="text-xl font-semibold text-white/90">Welcome to Soullab</h1>
          <p className="text-white/40 text-sm">Taking you to the Co-lab...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4">
      <div className="max-w-md w-full space-y-6">
        {/* Wordmark */}
        <div className="text-center">
          <p className="text-xs font-semibold tracking-[0.18em] text-white/30 uppercase">Soullab</p>
        </div>

        <div className="bg-zinc-900 border border-white/10 rounded-2xl p-8 space-y-5">
          <div className="text-center space-y-2">
            <h1 className="text-xl font-semibold text-white/90">You've been invited</h1>
            <p className="text-white/50 text-sm">
              <span className="text-amber-400/80">{inviterName}</span> has invited you to join a Soullab Co-lab.
            </p>
          </div>

          {message && (
            <div className="bg-zinc-800/60 border border-white/8 rounded-xl px-4 py-3">
              <p className="text-white/50 text-sm italic">"{message}"</p>
              <p className="text-white/25 text-xs mt-1">— {inviterName}</p>
            </div>
          )}

          <div className="bg-zinc-800/40 rounded-lg px-3 py-2.5 text-xs text-white/30">
            This invite is for <span className="text-white/50">{masked}</span>
          </div>

          {status === 'error' && (
            <p className="text-red-400/80 text-sm text-center">{errorMsg}</p>
          )}

          {currentMemberId && signedInMatchesInvite ? (
            /* Signed in as the invited address — accepting is what joins the Co-lab */
            <button
              onClick={accept}
              disabled={status === 'accepting'}
              className="w-full py-3 rounded-xl bg-amber-500 text-black text-sm font-semibold hover:bg-amber-400 transition-colors disabled:opacity-50"
            >
              {status === 'accepting' ? 'Accepting...' : 'Accept & join workspace'}
            </button>
          ) : currentMemberId ? (
            /* Signed in as someone else — never accept on their behalf */
            <div className="space-y-3">
              <p className="text-white/60 text-sm text-center">
                You&apos;re signed in with a different email address. This invite is for{' '}
                <span className="text-white/80">{masked}</span>, so you can&apos;t accept it from this account.
              </p>
              <button
                onClick={signOut}
                disabled={status === 'accepting'}
                className="w-full py-3 rounded-xl bg-amber-500 text-black text-sm font-semibold hover:bg-amber-400 transition-colors disabled:opacity-50"
              >
                Sign out and continue with {masked}
              </button>
            </div>
          ) : (
            /* Not signed in — the normal sign-in / sign-up flow (email code), then back here */
            <div className="space-y-3">
              <a
                href={inviteSigninHref(token)}
                className="block w-full py-3 rounded-xl bg-amber-500 text-black text-sm font-semibold hover:bg-amber-400 transition-colors text-center"
              >
                Sign in or create your account with {masked}
              </a>
              <p className="text-white/30 text-xs text-center">
                Use {masked}. We&apos;ll email a code to that address, then bring you back here to accept.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
