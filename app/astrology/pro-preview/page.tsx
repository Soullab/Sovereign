import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { getMemberIdFromSessionToken } from '@/lib/auth/getMemberFromRequest';
import { proMemberAllowed, proPreviewEnabled } from '@/lib/astrology/proAccess';
import ProAstrologyExperience from './ProAstrologyExperience';
import { proHelpEnabled } from '@/lib/astrology/proHelp';
import { proVoiceInputAvailable } from '@/lib/astrology/proVoice';

/**
 * Explicitly opt-in isolated preview, not an entitlement or a public Pro tier.
 * Disabled by default, even if this branch were accidentally included in a build.
 * Real production access will require separate entitlement and privacy gates.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Astrology Studio · Preview · Soullab',
  description: 'A member-authored, chart-first exploration of celestial and symbolic relationships. Private development preview.',
  robots: { index: false, follow: false },
};

export default async function AstrologyProPreviewPage() {
  if (!proPreviewEnabled(process.env)) notFound();

  // A signed-in account's identity is resolved by its server-issued,
  // unrevoked, unexpired session; never by the member-id claim cookie.
  // Browser navigation requires a cookie. Native header-only access to the
  // page is a separate, held integration problem; the API independently
  // verifies x-session-token and remains fail-closed.
  let memberId: string | null = null;
  try {
    const sessionCookie = (await cookies()).get('maia_session')?.value;
    memberId = await getMemberIdFromSessionToken(sessionCookie);
  } catch {
    notFound();
  }
  if (!memberId || !(await proMemberAllowed(memberId, process.env))) notFound();
  return <ProAstrologyExperience verifiedSessionMemberId={memberId} helpEnabled={proHelpEnabled(process.env)} voiceInputAvailable={proVoiceInputAvailable(process.env)} />;
}
