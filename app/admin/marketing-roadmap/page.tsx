'use client';

/**
 * Admin: Soullab Strategic Marketing Roadmap (proposal for review).
 *
 * The roadmap content is fetched from the admin-guarded API route and is never
 * bundled into this client file. Checkmarks and Studio statuses are SHARED planning
 * notes (MKT-CC-01): saved on the server with who changed them and when, so the
 * founder and the Marketing Director see the same board. They authorize nothing;
 * each Studio's release stays with its owner issue.
 *
 * Earlier versions kept these notes in this browser's localStorage. Those notes are
 * never uploaded automatically: the page offers a one-time import the person reviews
 * and confirms, and never deletes the browser copy.
 *
 * Layout (#2422 workspace design, step 1): five areas on this one page (Today, Create,
 * Roadmap, Team, Insights), switched in place so nothing typed is lost between them.
 * Two looks follow the local clock (Dune by day, Noir at dusk and night), and
 * a person may pin either; see lib/marketing/workspaceLight.ts. The panels, routes,
 * permissions and data paths are the ones this page already used.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Inter, Newsreader } from 'next/font/google';
import { ArrowUpRight, ChevronRight, ClipboardCopy } from 'lucide-react';
import { adminFetch } from '@/lib/admin/adminFetch';
import type { PlanningStatus, StrategicRoadmap } from '@/lib/marketing/strategicRoadmap2027';
import WritersGrowthPanel from '@/components/admin/marketing/WritersGrowthPanel';
import TeamRolesPanel from '@/components/admin/marketing/TeamRolesPanel';
import ColabPanel, { openInColab, type ColabPayload } from '@/components/admin/marketing/ColabPanel';
import DraftsPanel from '@/components/admin/marketing/DraftsPanel';
import TeamSuggestions from '@/components/admin/marketing/workspace/TeamSuggestions';
import OrientationPanel from '@/components/admin/marketing/OrientationPanel';
import { canReadTeamLibrary } from '@/lib/teamLibrary/readers';
import PlanWeekColumn from '@/components/admin/marketing/workspace/PlanWeekColumn';
import StrategyCorrections from '@/components/admin/marketing/workspace/StrategyCorrections';
import { applyStrategyEdits } from '@/lib/marketing/strategyEditsMerge';
import { applyPlanEdits, type EditEntry, type EditMap, type EditValue } from '@/lib/marketing/roadmapEditsMerge';
import { useWorkspaceLight } from '@/components/admin/marketing/workspace/useWorkspaceLight';
import {
  TalkWithMaia,
  WorkspacePhoneBar,
  WorkspaceRail,
  WorkspaceTabBar,
  isAreaId,
  type AreaId,
} from '@/components/admin/marketing/workspace/WorkspaceChrome';
import './workspace.css';

const serif = Newsreader({ subsets: ['latin'], style: ['normal', 'italic'], variable: '--font-dtw-serif', display: 'swap' });
const sans = Inter({ subsets: ['latin'], variable: '--font-dtw-sans', display: 'swap' });

type Entry = { version: string; changedAt: string; changedByRole: string | null };
type TaskEntry = Entry & { done: boolean };
type StudioEntry = Entry & { status: PlanningStatus };
type SharedState = { tasks: Record<string, TaskEntry>; studios: Record<string, StudioEntry> };

type Payload = {
  standing: { status: 'proposal'; ratified: boolean; notice: string };
  roadmap: StrategicRoadmap;
  state: SharedState | null;
  stateError: string | null;
  edits?: EditMap | null;
  editsError?: string | null;
  canEdit: boolean;
  role: string;
};

type Change =
  | { kind: 'task'; id: string; done: boolean }
  | { kind: 'studio'; id: string; status: PlanningStatus };

/** Pre-MKT-CC-01 browser-only keys. Read for the import offer; never written or deleted. */
const LEGACY_CHECKS_KEY = 'soullab_admin_marketing_plan_checks';
const LEGACY_STATUS_KEY = 'soullab_admin_marketing_studio_status';
/** Remembers that this browser's old notes were imported or set aside, so the offer isn't repeated. */
const LEGACY_HANDLED_KEY = 'soullab_admin_marketing_legacy_handled';

const ROLE_LABEL: Record<string, string> = { founder: 'Founder', cto: 'CTO', operations: 'Operations', admin_support: 'Admin support' };

function who(entry: Entry | undefined): string {
  if (!entry) return '';
  const role = entry.changedByRole ? ROLE_LABEL[entry.changedByRole] ?? entry.changedByRole : 'Someone';
  const when = new Date(entry.changedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${role} · ${when}`;
}

const STATUS_OPTIONS = [
  { value: 'unassessed', label: 'Unassessed', cls: 'border-white/15 bg-white/[0.03]' },
  { value: 'preparing', label: 'Preparing', cls: 'border-amber-400/40 bg-amber-400/10' },
  { value: 'ready', label: 'Ready for gate review', cls: 'border-teal-400/40 bg-teal-400/10' },
  { value: 'active', label: 'Marked active', cls: 'border-emerald-400/40 bg-emerald-400/10' },
  { value: 'held', label: 'Held', cls: 'border-rose-400/40 bg-rose-400/10' },
] as const;

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function markLegacyHandled() {
  try {
    window.localStorage.setItem(LEGACY_HANDLED_KEY, new Date().toISOString());
  } catch {
    /* storage unavailable: the offer may simply appear again */
  }
}

/**
 * The notes this browser kept before progress was shared, mapped to stable ids, that differ
 * from what is shared now. Positional keys are mapped against today's roadmap.
 */
function legacyDifferences(rm: StrategicRoadmap, state: SharedState): Change[] {
  try {
    if (window.localStorage.getItem(LEGACY_HANDLED_KEY)) return [];
  } catch {
    return [];
  }
  const out: Change[] = [];
  const checks = loadJson<Record<string, boolean>>(LEGACY_CHECKS_KEY, {});
  rm.plan.forEach((m) =>
    m.weeks.forEach((w, wi) =>
      w.tasks.forEach((t, ti) => {
        const local = checks[`${m.id}-${wi}-${ti}`];
        if (typeof local === 'boolean' && local !== (state.tasks[t.id]?.done ?? false)) {
          out.push({ kind: 'task', id: t.id, done: local });
        }
      }),
    ),
  );
  const statuses = loadJson<Record<string, string>>(LEGACY_STATUS_KEY, {});
  rm.studios.forEach((s) => {
    const local = statuses[s.name] as PlanningStatus | undefined;
    if (local && local !== (state.studios[s.id]?.status ?? 'unassessed')) {
      out.push({ kind: 'studio', id: s.id, status: local });
    }
  });
  return out;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const CREATIVE_FLOW = [
  { name: 'Discover', line: 'Gather what we know', where: 'Ask about this work, the Team Library, our voice' },
  { name: 'Compose', line: 'Write the draft', where: 'Every version is kept' },
  { name: 'Experience', line: 'See it take form', where: 'The Creative Field tools' },
  { name: 'Refine', line: 'Review as a team', where: 'Comments and approval; the founder authorizes publication' },
] as const;

/** One area of the workspace. Every area stays mounted, so unsaved typing survives a switch. */
function AreaPanel({ id, current, children }: { id: AreaId; current: AreaId; children: React.ReactNode }) {
  return (
    <section id={`area-${id}`} aria-labelledby={`area-${id}-title`} hidden={id !== current}>
      {children}
    </section>
  );
}

function AreaHead({ area, kicker, title, line, intro }: { area: AreaId; kicker: string; title: string; line?: string; intro?: string }) {
  return (
    <header className="mb-12 max-w-3xl lg:mb-16">
      <div className="flex items-center gap-4">
        <span className="dtw-kicker">{kicker}</span>
        <span aria-hidden className="h-px w-28" style={{ background: 'linear-gradient(90deg, var(--accent-line), transparent)' }} />
      </div>
      <h1 id={`area-${area}-title`} className="dtw-serif dtw-balance mt-4 text-[40px] font-light leading-[1.04] tracking-[-0.01em] sm:text-[52px] lg:text-[60px]">
        {title}
      </h1>
      {line && <p className="dtw-serif dtw-muted mt-3 text-[24px] font-light italic leading-snug sm:text-[28px]">{line}</p>}
      {intro && <p className="dtw-muted mt-5 text-[17px] leading-relaxed">{intro}</p>}
    </header>
  );
}

/** A part of the strategy, closed until someone opens it. */
function Disclosure({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <details className="dtw-line border-b">
      <summary className="flex min-h-[56px] flex-wrap items-baseline gap-x-5 gap-y-1 py-4">
        <ChevronRight aria-hidden className="dtw-disclosure-mark dtw-accent h-4 w-4 self-center" />
        <span className="dtw-serif text-[20px]">{title}</span>
        {hint && <span className="dtw-soft text-[14px]">{hint}</span>}
      </summary>
      <div className="min-w-0 pb-8 pl-9 pt-2">{children}</div>
    </details>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="dtw-line w-full max-w-full overflow-x-auto rounded-xl border">
      <table className="w-full text-left text-[15px]">
        <thead className="dtw-label">
          <tr>{head.map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="dtw-line border-t align-top">
              {r.map((c, j) => (
                <td key={j} className={`px-4 py-3 ${j === 0 ? 'dtw-ink font-medium' : 'dtw-muted'}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function MarketingRoadmapAdminPage() {
  const { light, preference, setPreference, ready } = useWorkspaceLight();
  const [area, setAreaState] = useState<AreaId>('today');
  const [firstName, setFirstName] = useState('');

  // A personal greeting from the session's own display name only.
  useEffect(() => {
    try {
      const first = (window.localStorage.getItem('explorerName') ?? '').trim().split(/\s+/)[0] ?? '';
      setFirstName(first === 'Friend' ? '' : first);
    } catch {
      /* storage unavailable: greet without a name */
    }
  }, []);

  // The greeting keeps the same clock as the light: it changes when the light does.
  const greeting = useMemo(() => {
    if (!ready) return '';
    const h = new Date().getHours();
    const part = h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 18 ? 'Good afternoon' : 'Good evening';
    return firstName ? `${part}, ${firstName}` : part;
  }, [ready, light, firstName]);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [month, setMonth] = useState<'dec' | 'jan' | 'feb'>('dec');
  const [shared, setShared] = useState<SharedState>({ tasks: {}, studios: {} });
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<EditMap>({});
  const [legacy, setLegacy] = useState<Change[]>([]);
  const [importing, setImporting] = useState(false);
  const [toast, setToast] = useState('');

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3500);
  };

  const load = useCallback(async () => {
    setPhase('loading');
    setError('');
    try {
      const res = await adminFetch('/api/admin/marketing-roadmap', { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        setError('This page is for founder, CTO and operations admins. Sign in with your own account in one of those roles to view the roadmap. The shared admin password is not accepted here.');
        setPhase('error');
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as Payload;
      setPayload(body);
      const state = body.state ?? { tasks: {}, studios: {} };
      setShared(state);
      setEdits(body.edits ?? {});
      setLegacy(body.state && body.canEdit ? legacyDifferences(body.roadmap, state) : []);
      setPhase('ready');
    } catch {
      setError('The roadmap could not be loaded just now. Try Refresh.');
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The Dream Team channel in Co-Lab and the plan's links to its decisions. Loaded on its own,
  // so Co-Lab being unreachable never stops the workspace from opening.
  const [colab, setColab] = useState<ColabPayload | null>(null);
  const [colabError, setColabError] = useState('');
  const loadColab = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/marketing-roadmap?colab=1', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      setColab((await res.json()) as ColabPayload);
      setColabError('');
    } catch {
      setColabError('Co-Lab could not be reached just now. Try Refresh.');
    }
  }, []);
  useEffect(() => {
    void loadColab();
  }, [loadColab]);

  // The area lives in the address's #fragment only: same route, and a refresh or a
  // shared link opens the same area.
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      if (isAreaId(h)) setAreaState(h);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);

  const goArea = (next: AreaId) => {
    setAreaState(next);
    window.history.replaceState(null, '', `#${next}`);
    window.scrollTo({ top: 0 });
  };

  const rm = payload?.roadmap;
  const canEdit = !!payload?.canEdit && !!payload?.state;
  // Corrections need their own read to have worked: nobody corrects a plan they can't see corrected.
  const canCorrect = canEdit && !!payload?.edits;
  // The plan as the team has corrected it; the written plan when there are no corrections.
  const plan = useMemo(() => (rm ? applyPlanEdits(rm.plan, edits) : []), [rm, edits]);
  // The strategy sections as the team has corrected them.
  const strategy = useMemo(() => (rm ? applyStrategyEdits(rm, edits) : null), [rm, edits]);
  const liveIds = useMemo(() => plan.flatMap((m) => m.weeks.flatMap((w) => w.tasks.map((t) => t.id))), [plan]);
  const totalTasks = liveIds.length;
  const decisionOf = useMemo(() => {
    const out: Record<string, { title: string | null }> = {};
    if (!colab) return out;
    const titles = new Map(colab.colab.state === 'open' ? colab.colab.decisions.map((d) => [d.id, d.title]) : []);
    for (const [taskId, l] of Object.entries(colab.links)) {
      if (l.decisionId) out[taskId] = { title: titles.get(l.decisionId) ?? null };
      else if (l.hidden) out[taskId] = { title: null };
    }
    return out;
  }, [colab]);
  const colabTeamId = colab?.colab.state === 'open' ? colab.colab.teamId : null;
  const openDecisions = colabTeamId ? () => openInColab(colabTeamId, '/team/decisions') : undefined;
  const doneTasks = liveIds.filter((id) => shared.tasks[id]?.done).length;
  const statusOf = (studioId: string): PlanningStatus => shared.studios[studioId]?.status ?? 'unassessed';
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    (rm?.studios ?? []).forEach((s) => {
      const v = shared.studios[s.id]?.status ?? 'unassessed';
      c[v] = (c[v] ?? 0) + 1;
    });
    return c;
  }, [rm, shared]);

  /** Saves one change against the version this page last saw. Returns false if it wasn't saved. */
  const save = async (change: Change, via?: 'browser-import'): Promise<boolean> => {
    const key = `${change.kind}:${change.id}`;
    const map = change.kind === 'task' ? shared.tasks : shared.studios;
    setPending((p) => ({ ...p, [key]: true }));
    try {
      const res = await adminFetch('/api/admin/marketing-roadmap', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...change, expectedVersion: map[change.id]?.version ?? null, ...(via ? { via } : {}) }),
      });
      const body = (await res.json().catch(() => ({}))) as { entry?: Entry; current?: Entry | null; error?: string };
      if (res.ok && body.entry) {
        setShared((s) =>
          change.kind === 'task'
            ? { ...s, tasks: { ...s.tasks, [change.id]: body.entry as TaskEntry } }
            : { ...s, studios: { ...s.studios, [change.id]: body.entry as StudioEntry } },
        );
        return true;
      }
      if (res.status === 409) {
        setShared((s) => {
          if (change.kind === 'task') {
            const tasks = { ...s.tasks };
            if (body.current) tasks[change.id] = body.current as TaskEntry; else delete tasks[change.id];
            return { ...s, tasks };
          }
          const studios = { ...s.studios };
          if (body.current) studios[change.id] = body.current as StudioEntry; else delete studios[change.id];
          return { ...s, studios };
        });
        flash('Someone else changed this just now. Showing their change; nothing of yours was saved.');
        return false;
      }
      flash(body.error ?? 'That change could not be saved.');
      return false;
    } catch {
      flash('That change could not be saved. Check your connection and try again.');
      return false;
    } finally {
      setPending((p) => {
        const next = { ...p };
        delete next[key];
        return next;
      });
    }
  };

  /** Saves one correction against the version this page last saw. Returns false if it wasn't saved. */
  const correct = async (key: string, value: EditValue | null): Promise<boolean | 'conflict'> => {
    const pk = `edit:${key}`;
    setPending((p) => ({ ...p, [pk]: true }));
    try {
      const res = await adminFetch('/api/admin/marketing-roadmap', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'edit', id: key, value, expectedVersion: edits[key]?.version ?? null }),
      });
      const body = (await res.json().catch(() => ({}))) as { entry?: EditEntry; current?: EditEntry | null; error?: string };
      if (res.ok && body.entry) {
        setEdits((e) => ({ ...e, [key]: body.entry as EditEntry }));
        flash(value === null ? 'Put back as written' : 'Saved');
        return true;
      }
      if (res.status === 409) {
        setEdits((e) => {
          const next = { ...e };
          if (body.current) next[key] = body.current; else delete next[key];
          return next;
        });
        // The editor closes so a second Save can't overwrite their change with an old draft.
        flash('Someone else changed this just now. Showing their change; nothing of yours was saved. Open it again to correct it.');
        return 'conflict';
      }
      flash(body.error ?? 'That change could not be saved.');
      return false;
    } catch {
      flash('That change could not be saved. Check your connection and try again.');
      return false;
    } finally {
      setPending((p) => {
        const next = { ...p };
        delete next[pk];
        return next;
      });
    }
  };

  const importLegacy = async () => {
    setImporting(true);
    let saved = 0;
    for (const change of legacy) if (await save(change, 'browser-import')) saved += 1;
    setImporting(false);
    if (saved === legacy.length) {
      markLegacyHandled();
      setLegacy([]);
      flash(`Imported ${saved} planning note${saved === 1 ? '' : 's'} from this browser.`);
    } else {
      flash(`Imported ${saved} of ${legacy.length}. The rest changed meanwhile; refresh to review them.`);
    }
  };

  const keepLegacyLocal = () => {
    markLegacyHandled();
    setLegacy([]);
  };

  const copyPlan = async () => {
    if (!rm) return;
    const out = ["Soullab — Heather's 90-day working plan (proposal, not ratified)", ''];
    plan.forEach((m) => {
      out.push(`${m.label.toUpperCase()} — ${m.title}${m.draft ? ' [draft to confirm]' : ''}`);
      m.weeks.forEach((w, wi) => {
        out.push(`  Week ${wi + 1}: ${w.title}`);
        w.tasks.forEach((t) => out.push(`    [${shared.tasks[t.id]?.done ? 'x' : ' '}] ${t.text}`));
      });
      out.push('');
    });
    flash((await copyText(out.join('\n'))) ? 'Plan copied' : 'Copy was blocked by the browser');
  };

  const copyStatus = async () => {
    if (!rm) return;
    const label = Object.fromEntries(STATUS_OPTIONS.map((o) => [o.value, o.label]));
    const out = ['Soullab Studio portfolio status (planning notes only; not authorization)', ''];
    rm.studios.forEach((s) =>
      out.push(`${s.name}: ${label[statusOf(s.id)]}${s.ownerIssue ? ` (release: #${s.ownerIssue})` : ' (no owner lane)'}`),
    );
    flash((await copyText(out.join('\n'))) ? 'Status copied' : 'Copy was blocked by the browser');
  };

  const legacyLabel = (c: Change): string => {
    if (!rm) return c.id;
    if (c.kind === 'studio') {
      const s = rm.studios.find((x) => x.id === c.id);
      return `${s?.name ?? c.id} → ${STATUS_OPTIONS.find((o) => o.value === c.status)?.label ?? c.status}`;
    }
    for (const m of rm.plan) for (const w of m.weeks) for (const t of w.tasks) {
      if (t.id === c.id) return `${c.done ? '✓' : '○'} ${t.text}`;
    }
    return c.id;
  };

  const current = plan.find((m) => m.id === month);

  const nextWeek = useMemo(() => {
    if (!rm) return null;
    for (const m of plan) {
      for (let wi = 0; wi < m.weeks.length; wi += 1) {
        const w = m.weeks[wi];
        if (w.tasks.some((t) => !shared.tasks[t.id]?.done)) return { month: m, week: w, n: wi + 1 };
      }
    }
    return null;
  }, [rm, plan, shared]);

  const statusLabel = (v: string) => STATUS_OPTIONS.find((o) => o.value === v)?.label ?? v;

  return (
    <div
      className={`dtw ${serif.variable} ${sans.variable}`}
      data-look={light.look}
      data-phase={light.phase}
      data-ready={ready ? 'true' : 'false'}
    >
      <div className="flex">
        <WorkspaceRail
          area={area}
          onArea={goArea}
          light={light}
          preference={preference}
          onPreference={setPreference}
          onRefresh={() => { void load(); void loadColab(); }}
          showLibrary={canReadTeamLibrary(payload?.role)}
        />

        <div className="min-w-0 flex-1">
          <WorkspacePhoneBar light={light} preference={preference} onPreference={setPreference} />

          <main className="relative mx-auto max-w-[1180px] px-5 pb-40 pt-10 sm:px-8 lg:px-16 lg:pb-40 lg:pt-16">

            {phase === 'loading' && !payload && (
              <div role="status" className="relative flex min-h-[60vh] flex-col items-center justify-center gap-5 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/holoflower-studio-transparent.png" alt="" width={56} height={56} className="dtw-breathe h-14 w-14" />
                <p className="dtw-serif dtw-muted text-[22px] font-light">Opening the workspace</p>
              </div>
            )}
            {phase === 'error' && (
              <div role="alert" className="relative mx-auto mt-[12vh] max-w-xl text-center">
                <p className="dtw-serif text-[30px] font-light leading-tight">The workspace didn&apos;t open just now.</p>
                <p className="dtw-muted mt-4 text-[16px]">{error}</p>
                <button type="button" onClick={() => void load()} className="dtw-button mt-8">Try again</button>
              </div>
            )}

            {payload && rm && (
              <div className="relative">
                {payload.stateError && (
                  <p className="mb-8 rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
                    {payload.stateError} Checkmarks and statuses are not showing shared progress, and changes are switched off until it loads. Try Refresh.
                  </p>
                )}
                {payload.editsError && (
                  <p className="mb-8 rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
                    {payload.editsError} Corrections are switched off until they load. Try Refresh.
                  </p>
                )}

                {/* TODAY */}
                <AreaPanel id="today" current={area}>
                  <AreaHead
                    area="today"
                    kicker="The Dream Team"
                    title={greeting || 'Welcome'}
                    line="Bring Soullab into the world."
                    intro="This is where the team plans and shares its marketing work: where we are, what is offered to you, and where things are kept. Nothing here is urgent, and nothing you type is published."
                  />
                  <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
                    <div className="min-w-0">
                      <OrientationPanel />
                    </div>
                    <div className="flex flex-col gap-6">
                      <div className="dtw-surface p-6">
                        <div className="dtw-label">Next in the 90-day plan</div>
                        {nextWeek ? (
                          <>
                            <p className="dtw-serif mt-2 text-[24px] leading-tight">{nextWeek.week.title}</p>
                            <p className="dtw-soft mt-1 text-[14px]">{nextWeek.month.label} · week {nextWeek.n}</p>
                            <ul className="mt-4">
                              {nextWeek.week.tasks.map((t) => {
                                const done = !!shared.tasks[t.id]?.done;
                                return (
                                  <li key={t.id} className="dtw-line flex items-start gap-3 border-t py-3 text-[15px] leading-snug">
                                    <span aria-hidden className="mt-1 h-3.5 w-3.5 flex-none rounded-full border" style={{ borderColor: 'var(--accent)', background: done ? 'var(--accent)' : 'transparent' }} />
                                    <span className={done ? 'dtw-soft line-through' : ''}>{t.text}<span className="sr-only">{done ? ' (done)' : ' (open)'}</span></span>
                                  </li>
                                );
                              })}
                            </ul>
                          </>
                        ) : (
                          <p className="dtw-serif mt-2 text-[22px]">Every task in the plan is done.</p>
                        )}
                        <p className="dtw-soft mt-3 text-[14px]">{doneTasks} of {totalTasks} plan tasks done</p>
                        <button type="button" onClick={() => goArea('roadmap')} className="dtw-accent mt-4 inline-flex min-h-[44px] items-center gap-2 text-[15px] underline decoration-1 underline-offset-4">
                          Open the plan <ChevronRight aria-hidden className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="dtw-surface p-6">
                        <div className="dtw-label">This season</div>
                        {strategy?.waves.rows[0] && (
                          <>
                            <p className="dtw-serif mt-2 text-[22px] leading-tight">{strategy.waves.rows[0].fields.studios.split(/\s*,\s*/).filter(Boolean).join(' and ')}</p>
                            <p className="dtw-soft mt-1 text-[14px]">Wave {String(strategy.waves.rows[0].fixed?.n ?? 1)} · {strategy.waves.rows[0].fields.when}</p>
                            <p className="dtw-muted mt-3 text-[15px]">{strategy.waves.rows[0].fields.aim}</p>
                          </>
                        )}
                        <ol className="mt-5 space-y-3">
                          {rm.phases.map((ph) => (
                            <li key={ph.id} className="grid grid-cols-[64px_1fr] gap-3 text-[14.5px]">
                              <span className="dtw-accent dtw-serif whitespace-nowrap text-[16px]">{ph.period}</span>
                              <span><span className="dtw-serif text-[16px]">{ph.id} · {ph.name}</span></span>
                            </li>
                          ))}
                        </ol>
                      </div>

                    </div>
                  </div>
                </AreaPanel>

                {/* CREATE */}
                <AreaPanel id="create" current={area}>
                  <AreaHead
                    area="create"
                    kicker="Create"
                    title="Make the work, together"
                    intro="Concepts, essays, stories, newsletters and campaign assets, written and revised together. Approval ends creative review; only the founder authorizes publication, and nothing here sends or posts."
                  />
                  <ol aria-label="How a piece moves" className="dtw-surface mb-10 grid gap-px overflow-hidden p-1.5 sm:grid-cols-2 lg:grid-cols-4">
                    {CREATIVE_FLOW.map((step, i) => (
                      <li key={step.name} className="rounded-[14px] px-5 py-4">
                        <div className="dtw-kicker">{String(i + 1).padStart(2, '0')} · {step.name}</div>
                        <p className="dtw-serif mt-1.5 text-[19px] leading-snug">{step.line}</p>
                        <p className="dtw-soft mt-1 text-[14px]">{step.where}</p>
                      </li>
                    ))}
                  </ol>
                  <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
                    <div className="min-w-0">
                      <DraftsPanel tasks={plan.flatMap((m) => m.weeks.flatMap((w) => w.tasks.map((t) => ({ id: t.id, text: t.text }))))} />
                    </div>
                    <div className="flex flex-col gap-6">
                      <Link href="/admin/creative-field" className="dtw-surface dtw-study block p-6">
                        <div className="flex items-baseline justify-between"><span className="dtw-label">Creative Field</span><ArrowUpRight aria-hidden className="dtw-accent h-4 w-4" /></div>
                        <p className="dtw-serif mt-2 text-[21px] leading-snug">The tools in one place, with what each licence allows.</p>
                        <p className="dtw-soft mt-2 text-[14px]">Still images, video, video with sound, and assembly.</p>
                      </Link>
                      {canReadTeamLibrary(payload?.role) && (
                        <Link href="/admin/team-library" className="dtw-surface dtw-study block p-6">
                          <div className="flex items-baseline justify-between"><span className="dtw-label">Team Library</span><ArrowUpRight aria-hidden className="dtw-accent h-4 w-4" /></div>
                          <p className="dtw-serif mt-2 text-[21px] leading-snug">The documents the team works from.</p>
                        </Link>
                      )}
                    </div>
                  </div>
                </AreaPanel>

                {/* ROADMAP */}
                <AreaPanel id="roadmap" current={area}>
                  <AreaHead area="roadmap" kicker={`Roadmap · ${rm.title}`} title={rm.period} intro={rm.strategy} />
                  <p className="dtw-soft -mt-6 mb-8 text-[15px]">{rm.owner} · <i>{rm.tagline}</i></p>

                  <div className="mb-8 space-y-4">
                    <div className="dtw-surface p-5">
                      <div className="dtw-label">Proposal for review, not ratified</div>
                      <p className="dtw-muted mt-2 text-[15px]">{payload.standing.notice.replace(/^Proposal for review, not ratified\.\s*/, '')}</p>
                    </div>
                    {legacy.length > 0 && (
                      <div className="space-y-3 rounded-xl border border-teal-400/30 bg-teal-400/10 p-4 text-sm">
                        <div className="font-semibold text-teal-200">This browser has {legacy.length} planning note{legacy.length === 1 ? '' : 's'} from before progress was shared</div>
                        <p className="dtw-muted">They differ from the shared board. Importing saves them under your name, as if you made each change now. Nothing is imported unless you choose to, and this browser&apos;s copy is left in place.</p>
                        <ul className="dtw-muted max-h-48 space-y-1 overflow-y-auto text-xs">
                          {legacy.map((c) => <li key={`${c.kind}:${c.id}`}>{legacyLabel(c)}</li>)}
                        </ul>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={importing} onClick={() => void importLegacy()} className="dtw-button disabled:opacity-50">
                            {importing ? 'Importing…' : `Import ${legacy.length} to the shared board`}
                          </button>
                          <button type="button" disabled={importing} onClick={keepLegacyLocal} className="dtw-pill disabled:opacity-50" style={{ minHeight: 44, padding: '0 18px' }}>
                            Don&apos;t import
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <ol aria-label="The four phases" className="dtw-surface mb-10 grid gap-px overflow-hidden p-1.5 sm:grid-cols-2 lg:grid-cols-4">
                    {rm.phases.map((ph) => (
                      <li key={ph.id} className="rounded-[14px] px-5 py-4">
                        <div className="dtw-kicker">{ph.period}</div>
                        <p className="dtw-serif mt-1.5 text-[21px]">{ph.id} · {ph.name}</p>
                        <p className="dtw-soft mt-1 text-[14px]">{ph.objective}</p>
                      </li>
                    ))}
                  </ol>

                  <section aria-labelledby="dtw-plan" className="dtw-surface mb-12 p-6 sm:p-8">
                    <div className="flex flex-wrap items-end justify-between gap-4">
                      <div>
                        <div className="dtw-label">Phase I · December 2026 – February 2027</div>
                        <h2 id="dtw-plan" className="dtw-serif mt-1 text-[30px] font-light leading-tight">Heather&apos;s 90-day working plan</h2>
                        {canCorrect && (
                          <p className="dtw-soft mt-1 max-w-xl text-[14px]">Correct any task or week heading, move it, add one or retire one. Each change shows who made it, and the plan as written can always be put back.</p>
                        )}
                      </div>
                      <p className="dtw-muted text-[15px]"><span className="dtw-serif dtw-accent text-[28px]">{doneTasks}</span> of {totalTasks} tasks done</p>
                    </div>
                    <div role="tablist" aria-label="Month" className="mt-6 flex flex-wrap gap-2">
                      {rm.plan.map((m) => (
                        <button
                          key={m.id}
                          role="tab"
                          aria-selected={month === m.id}
                          onClick={() => setMonth(m.id)}
                          className="dtw-pill"
                          style={{ minHeight: 40, padding: '0 16px', fontSize: 14.5, ...(month === m.id ? { borderColor: 'var(--accent)', background: 'var(--accent-wash)', color: 'var(--ink)' } : {}) }}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    {current && (
                      <>
                        <div className="mt-6">
                          <h3 className="dtw-serif text-[22px]">{current.title}</h3>
                          {current.note && <p className="dtw-accent mt-1 text-[15px]">{current.note}</p>}
                        </div>
                        <div className="mt-5 grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4">
                          {current.weeks.map((w, wi) => (
                            <PlanWeekColumn
                              key={`${current.id}-${wi}`}
                              month={current}
                              weekIndex={wi}
                              week={w}
                              allMonths={plan}
                              edits={edits}
                              doneOf={shared.tasks}
                              pending={pending}
                              canTick={canEdit}
                              canCorrect={canCorrect}
                              onTick={(id, done) => void save({ kind: 'task', id, done })}
                              onCorrect={correct}
                              decisionOf={decisionOf}
                              onOpenDecision={openDecisions}
                            />
                          ))}
                        </div>
                      </>
                    )}
                    <button type="button" onClick={() => void copyPlan()} className="dtw-pill mt-6 gap-2" style={{ minHeight: 44, padding: '0 18px' }}>
                      <ClipboardCopy aria-hidden className="h-4 w-4" /> Copy complete 90-day plan
                    </button>
                  </section>

                  <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="dtw-serif text-[26px] font-light">The full strategy</h2>
                    <span className="dtw-soft text-[14px]">Open any part when you need it</span>
                  </div>
                  <div className="dtw-line border-t">
                    <Disclosure title="Six parallel workstreams" hint="§2 · Who carries which part of the work">
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {(strategy?.workstreams.rows ?? []).map((w, i) => (
                          <div key={w.id} className="dtw-surface flex flex-col gap-2 p-4">
                            <span className="dtw-kicker">{String(i + 1).padStart(2, '0')}</span>
                            <h3 className="font-semibold">{w.fields.name}</h3>
                            <p className="dtw-muted text-sm">{w.fields.scope}</p>
                            <span className="dtw-accent mt-auto text-[13.5px]">{w.fields.owners}</span>
                          </div>
                        ))}
                      </div>
                      {strategy && <StrategyCorrections section="workstreams" data={strategy.workstreams} edits={edits} pending={pending} canCorrect={canCorrect} onCorrect={correct} />}
                    </Disclosure>
                    <Disclosure title="December's essential deliverables" hint="§4">
                      <Table head={['Deliverable', 'Purpose', 'Proposed owner']} rows={(strategy?.deliverables.rows ?? []).map((r) => [r.fields.name, r.fields.purpose, r.fields.owner])} />
                      {strategy && <StrategyCorrections section="deliverables" data={strategy.deliverables} edits={edits} pending={pending} canCorrect={canCorrect} onCorrect={correct} />}
                    </Disclosure>
                    <Disclosure title="Studio launch waves" hint="§5 · Phase II, March – May 2027">
                      <p className="dtw-muted mb-4 max-w-3xl text-sm">{rm.wavesNote}</p>
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {(strategy?.waves.rows ?? []).map((w) => (
                          <div key={w.id} className="dtw-surface space-y-2 p-4">
                            <div className="dtw-kicker">Wave {String(w.fixed?.n ?? '')} · {w.fields.when}</div>
                            <div className="flex flex-wrap gap-1.5">{w.fields.studios.split(/\s*,\s*/).filter(Boolean).map((s) => <span key={s} className="dtw-pill">{s}</span>)}</div>
                            <p className="dtw-muted text-sm">{w.fields.aim}</p>
                          </div>
                        ))}
                      </div>
                      {strategy && <StrategyCorrections section="waves" data={strategy.waves} edits={edits} pending={pending} canCorrect={canCorrect} onCorrect={correct} />}
                    </Disclosure>
                    <Disclosure title="Story candidates" hint="§5a · Each with its claim layer and gate">
                      <p className="dtw-muted mb-4 max-w-3xl text-sm">{rm.storiesNote}</p>
                      <div className="grid gap-3 md:grid-cols-2">
                        {(strategy?.stories.rows ?? []).map((row) => {
                          const st = row.fields;
                          const layer = String(row.fixed?.layer ?? 'Vision');
                          return (
                            <div key={row.id} className="dtw-surface min-w-0 space-y-2 p-4">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="dtw-pill">{layer}{layer === 'Live' ? '' : ' · not for public promotion'}</span>
                                <span className="dtw-soft text-[13.5px]">Wave {st.wave} · {st.studio}</span>
                              </div>
                              <h3 className="font-semibold">{st.name}</h3>
                              <p className="dtw-muted text-sm">{st.story}</p>
                              <p className="dtw-soft text-[13.5px]">Center of gravity: {st.centerOfGravity}</p>
                              <p className="dtw-soft text-[13.5px]">Standing: {st.standing}</p>
                              <p className="dtw-muted border-l-2 pl-3 text-[13.5px]" style={{ borderColor: 'var(--accent)' }}>{String(row.fixed?.gate ?? '')}</p>
                              <p className="dtw-soft text-[13px] [overflow-wrap:anywhere]">{st.source}</p>
                            </div>
                          );
                        })}
                      </div>
                      {strategy && <StrategyCorrections section="stories" data={strategy.stories} edits={edits} pending={pending} canCorrect={canCorrect} onCorrect={correct} />}
                    </Disclosure>
                    <Disclosure title="The repeatable Studio launch cycle" hint="§6">
                      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {rm.launchCycle.map(([t, name, desc]) => (
                          <li key={t} className="dtw-line border-t pt-3">
                            <div className="dtw-kicker">{t}</div>
                            <div className="dtw-serif mt-1 text-[18px]">{name}</div>
                            <p className="dtw-muted text-[14px]">{desc}</p>
                          </li>
                        ))}
                      </ol>
                      <p className="dtw-muted mt-5 border-l-2 pl-3 text-sm" style={{ borderColor: 'var(--accent)' }}>{rm.launchGate}</p>
                    </Disclosure>
                    <Disclosure title="À la carte commerce and membership" hint="§7">
                      <p className="dtw-muted mb-4 max-w-3xl text-sm">People should be able to move between offerings without creating new accounts or abandoning the relationships and work they have established.</p>
                      <ul className="flex flex-wrap gap-2">{rm.commerceRequirements.map((r) => <li key={r} className="dtw-pill" style={{ fontSize: 14 }}>{r}</li>)}</ul>
                    </Disclosure>
                    <Disclosure title="Interconnected experiences" hint="§8 · Phase III, June – August 2027">
                      <p className="dtw-muted mb-4 max-w-3xl text-sm">{rm.bundlesNote}</p>
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        {rm.bundles.map((b) => (
                          <div key={b.name} className="dtw-surface space-y-1 p-4">
                            <div className="dtw-kicker">{b.kind}</div>
                            <h3 className="font-semibold">{b.name}</h3>
                            <p className="dtw-muted text-sm">{b.parts}</p>
                          </div>
                        ))}
                      </div>
                    </Disclosure>
                    <Disclosure title="Partnership development" hint="§9">
                      <p className="dtw-muted mb-4 max-w-3xl text-sm">A community of contributors whose work has a natural place within Soullab, rather than an affiliate network.</p>
                      <Table head={['Community', 'Potential opportunity']} rows={(strategy?.partnerships.rows ?? []).map((r) => [r.fields.community, r.fields.opportunity])} />
                      {strategy && <StrategyCorrections section="partnerships" data={strategy.partnerships} edits={edits} pending={pending} canCorrect={canCorrect} onCorrect={correct} />}
                    </Disclosure>
                    <Disclosure title="Mature the ecosystem" hint="Phase IV, September – November 2027">
                      <Table head={['Strategic initiative', 'Intended result']} rows={rm.ecosystem} />
                    </Disclosure>
                    <Disclosure title="Development and marketing alignment" hint="§10">
                      <p className="dtw-muted max-w-3xl text-sm">{rm.alignment}</p>
                    </Disclosure>
                    <Disclosure title="Technical development dependencies" hint="§11">
                      <p className="dtw-muted mb-4 max-w-3xl text-sm">{rm.dependenciesNote}</p>
                      <Table head={['Capability', 'Priority', 'Marketing benefit']} rows={(strategy?.dependencies.rows ?? []).map((r) => [r.fields.capability, <span key={r.id} className="dtw-pill">{r.fields.priority}</span>, r.fields.benefit])} />
                      {strategy && <StrategyCorrections section="dependencies" data={strategy.dependencies} edits={edits} pending={pending} canCorrect={canCorrect} onCorrect={correct} />}
                    </Disclosure>
                    <Disclosure title="Studio portfolio" hint="§12 · Planning statuses; each release is decided in its owner issue">
                      <p className="dtw-muted mb-4 max-w-3xl text-sm">Every Studio starts unassessed. Statuses are shared planning notes; they do not authorize or activate campaigns. Each Studio&apos;s release is decided in its owner issue.</p>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {rm.studios.map((s) => {
                          const v = statusOf(s.id);
                          const entry = shared.studios[s.id];
                          return (
                            <div key={s.id} className="dtw-surface space-y-2 p-4">
                              <div className="dtw-serif text-[19px]">{s.name}</div>
                              <select
                                id={`studio-status-${s.id}`}
                                aria-label={`${s.name} planning status`}
                                value={v}
                                disabled={!canEdit || !!pending[`studio:${s.id}`]}
                                onChange={(e) => void save({ kind: 'studio', id: s.id, status: e.target.value as PlanningStatus })}
                                className="w-full rounded-md border border-white/10 bg-[#0d1117] px-3 py-2.5 text-[14.5px] disabled:opacity-60"
                              >
                                {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </select>
                              {entry && <div className="dtw-soft text-[13px]">{who(entry)}</div>}
                              <div className="dtw-soft text-[13.5px]">
                                {s.ownerIssue ? (
                                  <a href={`https://github.com/Soullab/Sovereign/issues/${s.ownerIssue}`} target="_blank" rel="noreferrer" className="underline decoration-1 underline-offset-4">
                                    Release decided in #{s.ownerIssue}
                                  </a>
                                ) : (
                                  'No owner lane yet: vision storytelling only'
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <button type="button" onClick={() => void copyStatus()} className="dtw-pill mt-5 gap-2" style={{ minHeight: 44, padding: '0 18px' }}>
                        <ClipboardCopy aria-hidden className="h-4 w-4" /> Export portfolio status
                      </button>
                    </Disclosure>
                    <Disclosure title="How we evaluate the first year" hint="§13">
                      <p className="dtw-muted mb-4 max-w-3xl text-sm">{rm.evaluationNote}</p>
                      <Table head={['Dimension', 'Success indicator']} rows={(strategy?.evaluation.rows ?? []).map((r) => [r.fields.dimension, r.fields.indicator])} />
                      {strategy && <StrategyCorrections section="evaluation" data={strategy.evaluation} edits={edits} pending={pending} canCorrect={canCorrect} onCorrect={correct} />}
                    </Disclosure>
                  </div>

                  <section className="mt-14 space-y-3 text-center">
                    <div className="dtw-label">Our North Star</div>
                    <h2 className="dtw-serif text-[36px] font-light leading-tight">{rm.northStar.headline}</h2>
                    <p className="dtw-muted">{rm.northStar.subline}</p>
                    {rm.northStar.lines.map((l) => <p key={l} className="dtw-muted mx-auto max-w-2xl text-[15px]">{l}</p>)}
                    <p className="dtw-accent dtw-serif mx-auto max-w-2xl text-[19px]">{rm.northStar.bridge}</p>
                  </section>
                </AreaPanel>

                {/* TEAM */}
                <AreaPanel id="team" current={area}>
                  <AreaHead
                    area="team"
                    kicker="Team"
                    title="Our roles this season"
                    intro="Each of us writes our own role, in our own words. Everyone here sees every answer, so we can shape our work together."
                  />
                  <TeamRolesPanel />
                  <div className="mb-5 mt-14">
                    <div className="dtw-kicker">Co-Lab</div>
                    <h2 className="dtw-serif mt-1 text-[28px] font-light">Where we talk and decide</h2>
                  </div>
                  <ColabPanel
                    data={colab}
                    error={colabError}
                    tasks={plan.flatMap((m) => m.weeks.flatMap((w) => w.tasks.map((t) => ({ id: t.id, text: t.text }))))}
                    canLink={canEdit}
                    onChanged={() => void loadColab()}
                    flash={flash}
                  />
                </AreaPanel>

                {/* SUGGESTIONS */}
                <AreaPanel id="suggestions" current={area}>
                  <AreaHead
                    area="suggestions"
                    kicker="Suggestions"
                    title="Suggestions"
                    intro="Ideas for new functions, changes or additions. Everyone on the team can see them."
                  />
                  <TeamSuggestions />
                </AreaPanel>

                {/* INSIGHTS */}
                <AreaPanel id="insights" current={area}>
                  <AreaHead
                    area="insights"
                    kicker="Insights"
                    title="How the work is moving"
                    intro="Read from the workspace's own shared records. Nothing here tracks anyone."
                  />
                  <div className="mb-12 grid gap-6 sm:grid-cols-2">
                    <div className="dtw-surface p-6">
                      <div className="dtw-label">The 90-day plan</div>
                      <p className="mt-2"><span className="dtw-serif text-[40px] font-light">{doneTasks}</span><span className="dtw-muted text-[16px]"> of {totalTasks} tasks done</span></p>
                      <button type="button" onClick={() => goArea('roadmap')} className="dtw-accent mt-2 inline-flex min-h-[44px] items-center gap-2 text-[15px] underline decoration-1 underline-offset-4">
                        Open the plan <ChevronRight aria-hidden className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="dtw-surface p-6">
                      <div className="dtw-label">Studios, by planning status</div>
                      <ul className="mt-3">
                        {STATUS_OPTIONS.filter((o) => (counts[o.value] ?? 0) > 0).map((o) => (
                          <li key={o.value} className="dtw-line flex items-baseline justify-between border-t py-2.5">
                            <span className="text-[15px]">{statusLabel(o.value)}</span>
                            <span className="dtw-serif text-[22px]">{counts[o.value]}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="dtw-soft mt-2 text-[13.5px]">Planning notes only; a release is decided in each Studio&apos;s owner issue.</p>
                    </div>
                  </div>
                  <div className="mb-5">
                    <div className="dtw-kicker">Writer&apos;s Studio</div>
                    <h2 className="dtw-serif mt-1 text-[28px] font-light">Growth control</h2>
                    <p className="dtw-muted mt-1 max-w-3xl text-[15px]">Targets and observed counts for the first paid offering, shared and attributed. Planning figures only: costs, pay, debt and cash are not shown here.</p>
                  </div>
                  <WritersGrowthPanel />
                </AreaPanel>
              </div>
            )}
          </main>
        </div>
      </div>

      <div className="dtw-dock pointer-events-none fixed bottom-0 left-[248px] right-0 z-20 hidden justify-center pb-7 pt-8 lg:flex">
        <TalkWithMaia className="pointer-events-auto w-[min(520px,70%)]" />
      </div>

      <div className="dtw-dock pointer-events-none fixed inset-x-0 bottom-0 z-20 pl-4 pr-[68px] pt-8 lg:hidden" style={{ paddingBottom: 'calc(68px + max(env(safe-area-inset-bottom), 6px))' }}>
        <TalkWithMaia compact className="pointer-events-auto" />
      </div>

      <WorkspaceTabBar area={area} onArea={goArea} />

      <div
        aria-live="polite"
        className={`fixed inset-x-0 bottom-40 z-40 flex justify-center px-4 transition-opacity lg:bottom-28 ${toast ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      >
        {toast && <span className="dtw-light-menu px-4 py-3 text-[15px]">{toast}</span>}
      </div>
    </div>
  );
}
