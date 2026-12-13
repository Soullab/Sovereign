/**
 * BOOK-AUTH-01 (founder ruling 2026-12-13): the complete Elemental Alchemy text
 * is for signed-in members. Access only — this layout renders nothing of its own.
 *
 * The access matrix already requires sign-in here, but the proxy lets an iOS
 * app request load pages unauthenticated (client-side auth), and this page
 * renders the manuscript on the server. So the verified session is checked here,
 * before the page's content is returned.
 *
 * Deliberately .ts: access only, no rendered surface, so it carries no Experience
 * Contract (scripts/check-design-canon.ts gates rendered .tsx surfaces).
 */
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getMemberIdIfAuthenticated } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function MembersOnlyBookLayout({ children }: { children: ReactNode }) {
  if (!(await getMemberIdIfAuthenticated())) redirect('/signin?next=%2Fbook-studio%2Fbook');
  return children;
}
