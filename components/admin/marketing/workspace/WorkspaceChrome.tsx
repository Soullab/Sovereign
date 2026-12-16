'use client';

/**
 * The marketing workspace's frame: the rail (desktop), the top bar and tab bar (phone),
 * the one quiet light control, and the way through to MAIA.
 *
 * Navigation here only switches which area of the same page is shown; no new routes.
 * The utility links are the ones the page already offered (Income Model, Creative
 * Field, Team Library, Refresh, back to admin).
 */

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Calculator,
  Check,
  Compass,
  Feather,
  Home,
  Lightbulb,
  Moon,
  Palette,
  RefreshCw,
  Sun,
  Sunrise,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  LOOK_PREFERENCE_OPTIONS,
  type LookPreference,
  type ResolvedLight,
} from '@/lib/marketing/workspaceLight';

export type AreaId = 'today' | 'create' | 'roadmap' | 'team' | 'suggestions' | 'insights';

export const AREAS: ReadonlyArray<{ id: AreaId; label: string; Icon: LucideIcon }> = [
  { id: 'today', label: 'Today', Icon: Home },
  { id: 'create', label: 'Create', Icon: Feather },
  { id: 'roadmap', label: 'Roadmap', Icon: Compass },
  { id: 'team', label: 'Team', Icon: Users },
  { id: 'suggestions', label: 'Suggestions', Icon: Lightbulb },
  { id: 'insights', label: 'Insights', Icon: BarChart3 },
];

export function isAreaId(v: string): v is AreaId {
  return AREAS.some((a) => a.id === v);
}

const HOLOFLOWER = '/holoflower-studio-transparent.png';

const PHASE_NAME: Record<ResolvedLight['phase'], string> = {
  dawn: 'Morning light',
  day: 'Daylight',
  dusk: 'Evening light',
  night: 'Night light',
};

function PhaseIcon({ phase, className }: { phase: ResolvedLight['phase']; className?: string }) {
  if (phase === 'dawn') return <Sunrise aria-hidden className={className} />;
  if (phase === 'day') return <Sun aria-hidden className={className} />;
  return <Moon aria-hidden className={className} />;
}

/** One quiet control: follow the day, or pin a look. Saved in this browser only. */
export function LightControl({
  light,
  preference,
  onChange,
  align = 'left',
  placement = 'above',
}: {
  light: ResolvedLight;
  preference: LookPreference;
  onChange: (p: LookPreference) => void;
  align?: 'left' | 'right';
  placement?: 'above' | 'below';
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const current = LOOK_PREFERENCE_OPTIONS.find((o) => o.value === preference) ?? LOOK_PREFERENCE_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className="dtw-pill gap-2"
        style={{ minHeight: 40, padding: '0 14px' }}
      >
        <PhaseIcon phase={light.phase} className="h-4 w-4 dtw-accent" />
        <span>{preference === 'auto' ? PHASE_NAME[light.phase] : current.label}</span>
        <span className="sr-only">: change the workspace&apos;s light</span>
      </button>
      {open && (
        <div
          id={menuId}
          role="radiogroup"
          aria-label="Workspace light"
          className={`dtw-light-menu absolute z-50 w-72 p-2 ${align === 'right' ? 'right-0' : 'left-0'} ${placement === 'above' ? 'bottom-full mb-2' : 'top-full mt-2'}`}
        >
          {LOOK_PREFERENCE_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={preference === o.value}
              className="dtw-light-option"
              onClick={() => {
                onChange(o.value);
                setOpen(false);
              }}
            >
              <span className="mt-0.5 h-4 w-4 flex-none">{preference === o.value && <Check aria-hidden className="h-4 w-4 dtw-accent" />}</span>
              <span>
                <span className="block text-[15px]">{o.label}</span>
                <span className="block text-[13px] dtw-soft">{o.note}</span>
              </span>
            </button>
          ))}
          <p className="px-3 pb-1 pt-2 text-[12.5px] leading-snug dtw-soft">
            Uses this device&apos;s clock only. Your choice stays in this browser.
          </p>
        </div>
      )}
    </div>
  );
}

function Mark() {
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={HOLOFLOWER} alt="" width={30} height={30} className="h-[30px] w-[30px]" />
      <span className="text-[13px] font-medium tracking-[0.36em]">SOULLAB</span>
    </div>
  );
}

type ChromeProps = {
  area: AreaId;
  onArea: (a: AreaId) => void;
  light: ResolvedLight;
  preference: LookPreference;
  onPreference: (p: LookPreference) => void;
  onRefresh: () => void;
  /** Team Library appears only for roles that can open it (founder ruling 2026-12-11, "Yes, hide it"). */
  showLibrary?: boolean;
};

/** Desktop rail: the five areas, the existing utility links, and the light control. */
export function WorkspaceRail({ area, onArea, light, preference, onPreference, onRefresh, showLibrary = false }: ChromeProps) {
  return (
    <aside className="dtw-rail sticky top-0 hidden h-screen w-[248px] flex-none flex-col border-r px-4 pb-5 pt-7 lg:flex">
      <div className="px-2"><Mark /></div>
      <nav aria-label="Workspace areas" className="mt-10 flex flex-col gap-1">
        {AREAS.map(({ id, label, Icon }) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={area === id ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              onArea(id);
            }}
            className="dtw-nav-item dtw-serif"
          >
            <Icon aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.4} />
            {label}
          </a>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-0.5">
        <div className="dtw-label px-3.5 pb-1">Also here</div>
        <Link href="/admin/creative-field" className="dtw-quiet-link"><Palette aria-hidden className="h-4 w-4" strokeWidth={1.5} />Creative Field</Link>
        {showLibrary && <Link href="/admin/team-library" className="dtw-quiet-link"><BookOpen aria-hidden className="h-4 w-4" strokeWidth={1.5} />Team Library</Link>}
        <Link href="/admin/income-model" className="dtw-quiet-link"><Calculator aria-hidden className="h-4 w-4" strokeWidth={1.5} />Income Model</Link>
        <button type="button" onClick={onRefresh} className="dtw-quiet-link"><RefreshCw aria-hidden className="h-4 w-4" strokeWidth={1.5} />Refresh</button>
        <Link href="/admin" className="dtw-quiet-link"><ArrowLeft aria-hidden className="h-4 w-4" strokeWidth={1.5} />Back to admin</Link>
        <div className="mt-3 px-1">
          <LightControl light={light} preference={preference} onChange={onPreference} />
        </div>
      </div>
    </aside>
  );
}

/** Phone top bar: the mark, the light control, and the way back to admin. */
export function WorkspacePhoneBar({ light, preference, onPreference }: Pick<ChromeProps, 'light' | 'preference' | 'onPreference'>) {
  return (
    <header className="dtw-rail sticky top-0 z-30 flex items-center justify-between gap-3 border-b px-4 py-2.5 lg:hidden">
      <div className="flex items-center gap-2">
        <Link href="/admin" aria-label="Back to admin" className="dtw-quiet-link" style={{ padding: '0 8px' }}>
          <ArrowLeft aria-hidden className="h-5 w-5" strokeWidth={1.5} />
        </Link>
        <Mark />
      </div>
      <LightControl light={light} preference={preference} onChange={onPreference} align="right" placement="below" />
    </header>
  );
}

/** Phone tab bar: the same five areas. */
export function WorkspaceTabBar({ area, onArea }: Pick<ChromeProps, 'area' | 'onArea'>) {
  return (
    <nav
      aria-label="Workspace areas"
      className="dtw-rail fixed inset-x-0 bottom-0 z-30 flex border-t px-1.5 lg:hidden"
      style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 6px)' }}
    >
      {AREAS.map(({ id, label, Icon }) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={area === id ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault();
            onArea(id);
          }}
          className="dtw-tab"
        >
          <Icon aria-hidden className="h-5 w-5" strokeWidth={1.4} />
          {label}
          <span className="dtw-tab-mark" />
        </a>
      ))}
    </nav>
  );
}

/** The pages the workspace links to, which wear the same light. */
export type LinkedPageId = 'creative-field' | 'team-library' | 'income-model';

const LINKED: ReadonlyArray<{ id: LinkedPageId; label: string; Icon: LucideIcon }> = [
  { id: 'creative-field', label: 'Creative Field', Icon: Palette },
  { id: 'team-library', label: 'Team Library', Icon: BookOpen },
  { id: 'income-model', label: 'Income Model', Icon: Calculator },
];

const WORKSPACE_HREF = '/admin/marketing-roadmap';

type LinkedChromeProps = Pick<ChromeProps, 'light' | 'preference' | 'onPreference'> & {
  current: LinkedPageId;
  onRefresh?: () => void;
  showLibrary?: boolean;
};

/** Desktop rail for a linked page: the way back to the workspace, its areas, and the same light. */
export function LinkedRail({ current, light, preference, onPreference, onRefresh, showLibrary = false }: LinkedChromeProps) {
  return (
    <aside className="dtw-rail sticky top-0 hidden h-screen w-[248px] flex-none flex-col border-r px-4 pb-5 pt-7 lg:flex">
      <div className="px-2"><Mark /></div>
      <Link href={WORKSPACE_HREF} className="dtw-nav-item dtw-serif mt-10">
        <ArrowLeft aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.4} />
        The workspace
      </Link>
      <nav aria-label="Workspace areas" className="mt-2 flex flex-col gap-0.5 pl-3">
        {AREAS.map(({ id, label, Icon }) => (
          <Link key={id} href={`${WORKSPACE_HREF}#${id}`} className="dtw-quiet-link">
            <Icon aria-hidden className="h-4 w-4" strokeWidth={1.5} />
            {label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-0.5">
        <div className="dtw-label px-3.5 pb-1">Also here</div>
        {LINKED.filter(({ id }) => id !== 'team-library' || showLibrary || current === id).map(({ id, label, Icon }) => (
          <Link
            key={id}
            href={`/admin/${id}`}
            aria-current={current === id ? 'page' : undefined}
            className="dtw-quiet-link"
          >
            <Icon aria-hidden className="h-4 w-4" strokeWidth={1.5} />
            {label}
          </Link>
        ))}
        {onRefresh && (
          <button type="button" onClick={onRefresh} className="dtw-quiet-link"><RefreshCw aria-hidden className="h-4 w-4" strokeWidth={1.5} />Refresh</button>
        )}
        <Link href="/admin" className="dtw-quiet-link"><ArrowLeft aria-hidden className="h-4 w-4" strokeWidth={1.5} />Back to admin</Link>
        <div className="mt-3 px-1">
          <LightControl light={light} preference={preference} onChange={onPreference} />
        </div>
      </div>
    </aside>
  );
}

/** Phone top bar for a linked page: back to the workspace, the mark, the light, and Refresh. */
export function LinkedPhoneBar({ light, preference, onPreference, onRefresh }: Omit<LinkedChromeProps, 'current'>) {
  return (
    <header className="dtw-rail sticky top-0 z-30 flex items-center justify-between gap-2 border-b px-3 py-2.5 lg:hidden">
      <div className="flex items-center gap-1.5">
        <Link href={WORKSPACE_HREF} aria-label="Back to the workspace" className="dtw-quiet-link" style={{ padding: '0 8px' }}>
          <ArrowLeft aria-hidden className="h-5 w-5" strokeWidth={1.5} />
        </Link>
        <Mark />
      </div>
      <div className="flex items-center gap-1">
        {onRefresh && (
          <button type="button" onClick={onRefresh} aria-label="Refresh" className="dtw-quiet-link" style={{ padding: '0 10px' }}>
            <RefreshCw aria-hidden className="h-[18px] w-[18px]" strokeWidth={1.5} />
          </button>
        )}
        <LightControl light={light} preference={preference} onChange={onPreference} align="right" placement="below" />
      </div>
    </header>
  );
}

/** The way through to MAIA: opens the existing MAIA surface, nothing new. */
export function TalkWithMaia({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Link href="/maia" className={`dtw-maia ${className}`} style={compact ? { minHeight: 48, padding: '0 18px' } : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={HOLOFLOWER} alt="" width={24} height={24} className="h-6 w-6" />
      <span className={`dtw-serif font-light ${compact ? 'text-[18px]' : 'text-[20px]'}`}>Talk with MAIA</span>
      <span className="dtw-label ml-auto" style={{ fontSize: 11 }}>Opens MAIA</span>
    </Link>
  );
}
