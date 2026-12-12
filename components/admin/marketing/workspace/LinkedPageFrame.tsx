'use client';

/**
 * The frame for the pages the marketing workspace links to (Creative Field, Team Library,
 * Income Model): the same light, type and surfaces as the workspace, and a way back to it.
 *
 * Look only. Each page keeps its own content, data, routes, permissions and API calls;
 * this frame adds no request of its own.
 */

import { canReadTeamLibrary } from '@/lib/teamLibrary/readers';
import type { ReactNode } from 'react';
import { Inter, Newsreader } from 'next/font/google';
import { useWorkspaceLight } from '@/components/admin/marketing/workspace/useWorkspaceLight';
import { LinkedPhoneBar, LinkedRail, type LinkedPageId } from '@/components/admin/marketing/workspace/WorkspaceChrome';
import '@/app/admin/marketing-roadmap/workspace.css';

const serif = Newsreader({ subsets: ['latin'], style: ['normal', 'italic'], variable: '--font-dtw-serif', display: 'swap' });
const sans = Inter({ subsets: ['latin'], variable: '--font-dtw-sans', display: 'swap' });

export function LinkedPageFrame({
  current,
  kicker,
  title,
  line,
  onRefresh,
  role,
  children,
}: {
  current: LinkedPageId;
  /** The viewer's admin role, when the page knows it. Unknown roles see no Team Library link. */
  role?: string | null;
  kicker: string;
  title: string;
  line?: string;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  const { light, preference, setPreference, ready } = useWorkspaceLight();

  return (
    <div
      className={`dtw dtw-linked ${serif.variable} ${sans.variable}`}
      data-look={light.look}
      data-phase={light.phase}
      data-ready={ready ? 'true' : 'false'}
    >
      <div className="flex">
        <LinkedRail current={current} light={light} preference={preference} onPreference={setPreference} onRefresh={onRefresh} showLibrary={canReadTeamLibrary(role)} />

        <div className="min-w-0 flex-1">
          <LinkedPhoneBar light={light} preference={preference} onPreference={setPreference} onRefresh={onRefresh} />

          <main className="relative mx-auto max-w-[1180px] px-5 pb-28 pt-10 sm:px-8 lg:px-16 lg:pb-24 lg:pt-16">
            <header className="mb-12 max-w-3xl lg:mb-14">
              <div className="flex items-center gap-4">
                <span className="dtw-kicker">{kicker}</span>
                <span aria-hidden className="hidden h-px w-28 flex-none sm:block" style={{ background: 'linear-gradient(90deg, var(--accent-line), transparent)' }} />
              </div>
              <h1 className="dtw-serif dtw-balance mt-4 text-[40px] font-light leading-[1.04] tracking-[-0.01em] sm:text-[52px] lg:text-[60px]">
                {title}
              </h1>
              {line && <p className="dtw-serif dtw-muted dtw-balance mt-3 text-[22px] font-light italic leading-snug sm:text-[26px]">{line}</p>}
            </header>
            {children}
          </main>
        </div>
      </div>

      {/* A quiet band at the foot of the page, so the site-wide bug button sits on the
          ground rather than over the content as it scrolls. */}
      <div aria-hidden className="dtw-dock pointer-events-none fixed bottom-0 right-0 z-20 h-[76px] left-0 lg:left-[248px]" />
    </div>
  );
}

/** Loading, in the workspace's own manner: the holoflower breathing, a quiet line. */
export function LinkedPageLoading({ text }: { text: string }) {
  return (
    <div role="status" className="flex min-h-[40vh] flex-col items-center justify-center gap-5 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/holoflower-studio-transparent.png" alt="" width={56} height={56} className="dtw-breathe h-14 w-14" />
      <p className="dtw-serif dtw-muted text-[22px] font-light">{text}</p>
    </div>
  );
}
