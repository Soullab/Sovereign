'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { clearLivingBookmarks } from '@/lib/writersStudio/livingBookmark';
import { apiFetch, clearConversationCaches } from '@/lib/http/apiBase';

/** How long the server sign-out may take before it counts as unconfirmed. */
const SIGNOUT_TIMEOUT_MS = 8000;

/**
 * End the server session: POST /api/members/signout, the same revoke /maia and
 * the account menus use. apiFetch carries the cookie on the web and
 * x-session-token on Safari/iOS. A non-2xx answer, a network failure or no
 * answer within SIGNOUT_TIMEOUT_MS counts as unconfirmed. (#1819)
 */
async function revokeServerSession(sessionToken: string | null): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SIGNOUT_TIMEOUT_MS);
  try {
    const response = await apiFetch('/api/members/signout', {
      method: 'POST',
      signal: controller.signal,
      // After local cleanup the stored token is gone, so a retry sends the one
      // held in memory for this page.
      ...(sessionToken ? { headers: { 'x-session-token': sessionToken } } : {}),
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ends the server session, clears local auth state and cached conversations,
 * then redirects to sign-in. If the server sign-out cannot be confirmed, this
 * device is still cleared and the page says so, with a way to try again.
 */
export default function SignOutPage() {
  const router = useRouter();
  const [status, setStatus] = useState<'working' | 'unconfirmed'>('working');
  const sessionTokenRef = useRef<string | null>(null);
  const cancelledRef = useRef(false);
  const startedRef = useRef(false);
  const routerRef = useRef(router);
  routerRef.current = router;

  const finish = useCallback((confirmed: boolean) => {
    if (cancelledRef.current) return;
    if (confirmed) routerRef.current.replace('/signin');
    else setStatus('unconfirmed');
  }, []);

  // Sign-out runs once per page visit, even if the effect re-runs
  // (React StrictMode remount, a new router object).
  useEffect(() => {
    cancelledRef.current = false;
    if (startedRef.current) {
      return () => {
        cancelledRef.current = true;
      };
    }
    startedRef.current = true;

    async function signOut() {
      try {
        sessionTokenRef.current = localStorage.getItem('maia_session_token');
      } catch {
        sessionTokenRef.current = null;
      }

      const confirmed = await revokeServerSession(null);

      // Clear all known auth keys from localStorage
      try {
        localStorage.removeItem('beta_user');
        localStorage.removeItem('memberId');
        localStorage.removeItem('maia_session_token');
      } catch {
        // localStorage unavailable — continue anyway
      }
      /* the Writer's Studio's cursor and scroll positions leave the device too (contract studio-signout-bookmark-clearing) */
      clearLivingBookmarks();

      // Cached conversations of this account leave the device too (#1819)
      clearConversationCaches();

      // Clear the maia_member_id cookie (server-side auth)
      document.cookie = 'maia_member_id=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';

      finish(confirmed);
    }

    void signOut();
    return () => {
      cancelledRef.current = true;
    };
  }, [finish]);

  const retry = useCallback(async () => {
    setStatus('working');
    finish(await revokeServerSession(sessionTokenRef.current));
  }, [finish]);

  if (status === 'unconfirmed') {
    return (
      <div className="min-h-screen bg-[#1a1a2e] flex items-center justify-center px-6">
        <div role="alert" className="max-w-sm text-center space-y-4">
          <p className="text-slate-200 text-sm">
            This device is signed out. Sign-out on the server is still unconfirmed.
          </p>
          <p className="text-slate-400 text-sm">
            Check your connection and try again to finish signing out everywhere.
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={retry}
              className="rounded-md bg-slate-200 px-4 py-2 text-sm text-[#1a1a2e]"
            >
              Try again
            </button>
            <a href="/signin" className="text-sm text-slate-400 underline">
              Continue to sign in
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#1a1a2e] flex items-center justify-center">
      <p className="text-slate-400 text-sm">Signing out…</p>
    </div>
  );
}
