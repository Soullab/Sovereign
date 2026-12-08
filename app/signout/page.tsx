'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { clearLivingBookmarks } from '@/lib/writersStudio/livingBookmark';
import { apiFetch, clearConversationCaches } from '@/lib/http/apiBase';

/**
 * Ends the server session, clears local auth state and cached conversations,
 * then redirects to sign-in. Hitting this page is safe to do from any browser tab.
 */
export default function SignOutPage() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    async function signOut() {
      // End the SERVER session the same way /maia and the account menus do:
      // POST /api/members/signout revokes it and clears the httpOnly cookies.
      // apiFetch carries the cookie on the web and x-session-token on iOS. (#1819)
      try {
        await apiFetch('/api/members/signout', { method: 'POST' });
      } catch {
        // Server unreachable — continue with local cleanup anyway.
      }

      // Clear all known auth keys from localStorage
      try {
        localStorage.removeItem('beta_user');
        localStorage.removeItem('memberId');
        localStorage.removeItem('maia_session_token');
      } catch {
        // localStorage unavailable — continue to redirect anyway
      }
      /* the Writer's Studio's cursor and scroll positions leave the device too (contract studio-signout-bookmark-clearing) */
      clearLivingBookmarks();

      // Cached conversations of this account leave the device too (#1819)
      clearConversationCaches();

      // Clear the maia_member_id cookie (server-side auth)
      document.cookie = 'maia_member_id=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';

      if (!cancelled) router.replace('/signin');
    }

    void signOut();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-[#1a1a2e] flex items-center justify-center">
      <p className="text-slate-400 text-sm">Signing out…</p>
    </div>
  );
}
