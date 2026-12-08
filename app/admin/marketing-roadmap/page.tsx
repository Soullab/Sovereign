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
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, BookOpen, Calculator, ClipboardCopy, Map as MapIcon, Palette, RefreshCw } from 'lucide-react';
import { adminFetch } from '@/lib/admin/adminFetch';
import type { PlanningStatus, StrategicRoadmap } from '@/lib/marketing/strategicRoadmap2027';
import WritersGrowthPanel from '@/components/admin/marketing/WritersGrowthPanel';
import TeamRolesPanel from '@/components/admin/marketing/TeamRolesPanel';
import DraftsPanel from '@/components/admin/marketing/DraftsPanel';
import OrientationPanel from '@/components/admin/marketing/OrientationPanel';

type Entry = { version: string; changedAt: string; changedByRole: string | null };
type TaskEntry = Entry & { done: boolean };
type StudioEntry = Entry & { status: PlanningStatus };
type SharedState = { tasks: Record<string, TaskEntry>; studios: Record<string, StudioEntry> };

type Payload = {
  standing: { status: 'proposal'; ratified: boolean; notice: string };
  roadmap: StrategicRoadmap;
  state: SharedState | null;
  stateError: string | null;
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

function Section({ num, title, note, children }: { num?: string; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        {num && <div className="font-mono text-xs text-teal-300">{num}</div>}
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {note && <p className="max-w-3xl text-sm text-white/55">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function PhaseBand({ label, title, note }: { label: string; title: string; note?: string }) {
  return (
    <div className="space-y-1 border-t border-white/10 pt-8">
      <div className="font-mono text-xs uppercase tracking-widest text-amber-300/80">{label}</div>
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {note && <p className="max-w-3xl text-sm text-white/55">{note}</p>}
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-white/10">
      <table className="w-full text-left text-sm">
        <thead className="bg-white/[0.04] font-mono text-[11px] uppercase tracking-wider text-white/45">
          <tr>{head.map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-white/10 align-top">
              {r.map((c, j) => (
                <td key={j} className={`px-4 py-2.5 ${j === 0 ? 'font-medium text-white' : 'text-white/70'}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function MarketingRoadmapAdminPage() {
  const router = useRouter();
  const [payload, setPayload] = useState<Payload | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [month, setMonth] = useState<'dec' | 'jan' | 'feb'>('dec');
  const [shared, setShared] = useState<SharedState>({ tasks: {}, studios: {} });
  const [pending, setPending] = useState<Record<string, boolean>>({});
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

  const rm = payload?.roadmap;
  const canEdit = !!payload?.canEdit && !!payload?.state;
  const totalTasks = useMemo(
    () => (rm ? rm.plan.reduce((n, m) => n + m.weeks.reduce((k, w) => k + w.tasks.length, 0), 0) : 0),
    [rm],
  );
  const doneTasks = Object.values(shared.tasks).filter((t) => t.done).length;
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
    rm.plan.forEach((m) => {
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

  const current = rm?.plan.find((m) => m.id === month);

  return (
    <main className="min-h-screen bg-[#0d1117] text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0d1117]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label="Back to admin"
              onClick={() => router.push('/admin')}
              className="rounded-lg p-2 text-white/50 transition hover:bg-white/5 hover:text-white"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <MapIcon className="h-5 w-5 text-teal-300" />
                <h1 className="text-lg font-semibold tracking-tight">Marketing Roadmap</h1>
              </div>
              <p className="mt-0.5 text-xs text-white/40">December 2026 – November 2027 · proposal for review</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => router.push('/admin/income-model')}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <Calculator className="h-3.5 w-3.5" />
              Income Model
            </button>
            <button
              type="button"
              onClick={() => router.push('/admin/creative-field')}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <Palette className="h-3.5 w-3.5" />
              Creative Field
            </button>
            <button
              type="button"
              onClick={() => router.push('/admin/team-library')}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Team Library
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-12 px-6 py-10">
        {phase === 'loading' && !payload && <p className="text-sm text-white/45">Opening the roadmap…</p>}
        {phase === 'error' && <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>}

        {payload && rm && (
          <>
            <div className="space-y-4">
              <div className="font-mono text-xs tracking-[0.5em] text-teal-300">S O U L L A B</div>
              <h2 className="text-3xl font-semibold tracking-tight">{rm.title}</h2>
              <p className="max-w-3xl text-white/65">{rm.strategy}</p>
              <p className="text-sm text-white/50">{rm.owner} · {rm.period} · <i>{rm.tagline}</i></p>
              <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
                <div className="mb-1 font-semibold text-amber-300">Proposal for review, not ratified</div>
                {payload.standing.notice}
              </div>
              {payload.stateError && (
                <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
                  {payload.stateError} Checkmarks and statuses below are not showing shared progress, and changes are switched off until it loads. Try Refresh.
                </p>
              )}
              {legacy.length > 0 && (
                <div className="space-y-3 rounded-xl border border-teal-400/30 bg-teal-400/10 p-4 text-sm text-teal-50">
                  <div className="font-semibold text-teal-200">This browser has {legacy.length} planning note{legacy.length === 1 ? '' : 's'} from before progress was shared</div>
                  <p className="text-teal-50/80">They differ from the shared board. Importing saves them under your name, as if you made each change now. Nothing is imported unless you choose to, and this browser&apos;s copy is left in place.</p>
                  <ul className="max-h-48 space-y-1 overflow-y-auto font-mono text-xs text-teal-50/80">
                    {legacy.map((c) => <li key={`${c.kind}:${c.id}`}>{legacyLabel(c)}</li>)}
                  </ul>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={importing} onClick={() => void importLegacy()} className="rounded-lg bg-teal-400/20 px-3 py-2 text-xs font-medium text-teal-50 hover:bg-teal-400/30 disabled:opacity-50">
                      {importing ? 'Importing…' : `Import ${legacy.length} to the shared board`}
                    </button>
                    <button type="button" disabled={importing} onClick={keepLegacyLocal} className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white/70 hover:bg-white/5 disabled:opacity-50">
                      Don&apos;t import
                    </button>
                  </div>
                </div>
              )}
            </div>

            <Section
              num="Start here"
              title="Finding your way"
              note="Where we are, what is offered to you, and how to get an answer. Nothing here is urgent, and nothing you type is published."
            >
              <OrientationPanel />
            </Section>

            <Section
              num="Team"
              title="Our roles this season"
              note="Each of us writes our own role, in our own words. Everyone here sees every answer, so we can shape our work together."
            >
              <TeamRolesPanel />
            </Section>

            <Section
              num="Creative"
              title="Drafts"
              note="Concepts, essays, stories, newsletters and campaign assets, written and revised together. Approval ends creative review; only the founder authorizes publication, and nothing here sends or posts."
            >
              <DraftsPanel tasks={rm.plan.flatMap((m) => m.weeks.flatMap((w) => w.tasks))} />
            </Section>

            <Section
              num="Writer's Studio"
              title="Growth control"
              note="Targets and observed counts for the first paid offering, shared and attributed. Planning figures only: costs, pay, debt and cash are not shown here."
            >
              <WritersGrowthPanel />
            </Section>

            <Section num="§1" title="The twelve-month roadmap" note="Proposed planning windows. Campaign activation depends on verified product readiness, approved offerings and release authorization.">
              <Table head={['Phase', 'Period', 'Strategic objective']} rows={rm.phases.map((p) => [`${p.id} · ${p.name}`, p.period, p.objective])} />
            </Section>

            <Section num="§2" title="Six parallel workstreams">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {rm.workstreams.map((w) => (
                  <div key={w.n} className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <span className="font-mono text-xs text-teal-300">{w.n}</span>
                    <h3 className="font-semibold">{w.name}</h3>
                    <p className="text-sm text-white/55">{w.scope}</p>
                    <span className="mt-auto font-mono text-xs text-amber-300/80">{w.owners}</span>
                  </div>
                ))}
              </div>
            </Section>

            <PhaseBand label="Phase I · December 2026 – February 2027" title="Establish the foundation" />

            <Section num="§3" title="Heather's 90-day working plan">
              <div className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div role="tablist" aria-label="Month" className="flex gap-1 rounded-lg bg-white/5 p-1">
                    {rm.plan.map((m) => (
                      <button
                        key={m.id}
                        role="tab"
                        aria-selected={month === m.id}
                        onClick={() => setMonth(m.id)}
                        className={`rounded-md px-3 py-1.5 text-sm font-medium ${month === m.id ? 'bg-white/10 text-white' : 'text-white/50 hover:text-white'}`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-3 font-mono text-xs text-white/55 tabular-nums">
                    {doneTasks} / {totalTasks} tasks
                    <div className="h-1.5 w-32 overflow-hidden rounded bg-white/10">
                      <div className="h-full bg-teal-400 transition-all" style={{ width: `${totalTasks ? (doneTasks / totalTasks) * 100 : 0}%` }} />
                    </div>
                  </div>
                </div>
                {current && (
                  <>
                    <div>
                      <h3 className="font-semibold">{current.title}</h3>
                      {current.note && <p className="text-sm text-amber-300/80">{current.note}</p>}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {current.weeks.map((w, wi) => (
                        <div key={w.title} className="space-y-2 rounded-lg border border-white/10 p-3">
                          <div className="font-mono text-[11px] uppercase tracking-wider text-white/40">Week {wi + 1}</div>
                          <h4 className="text-sm font-semibold">{w.title}</h4>
                          {w.tasks.map((t) => {
                            const entry = shared.tasks[t.id];
                            const done = !!entry?.done;
                            const busy = !!pending[`task:${t.id}`];
                            return (
                              <label key={t.id} htmlFor={t.id} className={`flex items-start gap-2 text-sm leading-snug ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}>
                                <input
                                  id={t.id}
                                  type="checkbox"
                                  checked={done}
                                  disabled={!canEdit || busy}
                                  onChange={(e) => void save({ kind: 'task', id: t.id, done: e.target.checked })}
                                  className="mt-0.5 accent-teal-400"
                                />
                                <span>
                                  <span className={done ? 'text-white/40 line-through' : 'text-white/80'}>{t.text}</span>
                                  {entry && <span className="block font-mono text-[10px] text-white/35">{done ? 'done' : 'reopened'} · {who(entry)}</span>}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => void copyPlan()} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/70 hover:bg-white/5 hover:text-white">
                    <ClipboardCopy className="h-3.5 w-3.5" /> Copy complete 90-day plan
                  </button>
                  <span aria-live="polite" className="text-xs text-emerald-300">{toast}</span>
                </div>
              </div>
            </Section>

            <Section num="§4" title="December's essential deliverables">
              <Table head={['Deliverable', 'Purpose', 'Proposed owner']} rows={rm.decemberDeliverables} />
            </Section>

            <PhaseBand label="Phase II · March – May 2027" title="Activate the Doorways" />

            <Section num="§5" title="Studio launch waves" note={rm.wavesNote}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {rm.waves.map((w) => (
                  <div key={w.n} className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <div className="font-mono text-xs text-amber-300/80">Wave {w.n} · {w.when}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {w.studios.map((s) => <span key={s} className="rounded-full bg-teal-400/15 px-2.5 py-0.5 text-xs font-medium text-teal-200">{s}</span>)}
                    </div>
                    <p className="text-sm text-white/55">{w.aim}</p>
                  </div>
                ))}
              </div>
            </Section>

            <Section num="§5a" title="Story candidates" note={rm.storiesNote}>
              <div className="grid gap-3 md:grid-cols-2">
                {rm.stories.map((st) => (
                  <div key={st.name} className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider ${st.layer === 'Live' ? 'bg-emerald-400/15 text-emerald-200' : 'bg-amber-400/15 text-amber-200'}`}>{st.layer}{st.layer === 'Live' ? '' : ' · not for public promotion'}</span>
                      <span className="font-mono text-xs text-white/40">Wave {st.wave} · {st.studio}</span>
                    </div>
                    <h3 className="font-semibold">{st.name}</h3>
                    <p className="text-sm text-white/75">{st.story}</p>
                    <p className="text-xs text-white/55"><span className="text-white/40">Center of gravity:</span> {st.centerOfGravity}</p>
                    <p className="text-xs text-white/55"><span className="text-white/40">Standing:</span> {st.standing}</p>
                    <p className="border-l-2 border-teal-400 pl-3 text-xs text-white/70">{st.gate}</p>
                    <p className="font-mono text-[11px] text-white/35">{st.source}</p>
                  </div>
                ))}
              </div>
            </Section>

            <Section num="§6" title="The repeatable Studio launch cycle">
              <div className="grid overflow-hidden rounded-xl border border-white/10 md:grid-cols-7">
                {rm.launchCycle.map(([t, name, desc]) => (
                  <div key={t} className={`space-y-1 border-b border-white/10 p-3 md:border-b-0 md:border-r ${t === 'Launch' ? 'bg-teal-400/10' : ''}`}>
                    <div className={`font-mono text-xs ${t === 'Launch' ? 'text-teal-300' : 'text-white/40'}`}>{t}</div>
                    <div className="text-sm font-semibold">{name}</div>
                    <p className="text-xs text-white/50">{desc}</p>
                  </div>
                ))}
              </div>
              <p className="border-l-2 border-teal-400 pl-3 text-sm text-white/75">{rm.launchGate}</p>
            </Section>

            <Section num="§7" title="À la carte commerce and membership pathways" note="People should be able to move between offerings without creating new accounts or abandoning the relationships and work they have established.">
              <ul className="flex flex-wrap gap-2">
                {rm.commerceRequirements.map((r) => <li key={r} className="rounded-lg border border-white/10 px-3 py-1.5 text-sm text-white/75">{r}</li>)}
              </ul>
            </Section>

            <PhaseBand label="Phase III · June – August 2027" title="Expand participation" />

            <Section num="§8" title="From individual offerings to interconnected experiences" note={rm.bundlesNote}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {rm.bundles.map((b) => (
                  <div key={b.name} className="space-y-1 rounded-xl border border-dashed border-white/15 p-4">
                    <div className="font-mono text-[11px] uppercase tracking-wider text-amber-300/80">{b.kind}</div>
                    <h3 className="font-semibold">{b.name}</h3>
                    <p className="text-sm text-white/55">{b.parts}</p>
                  </div>
                ))}
              </div>
            </Section>

            <Section num="§9" title="Partnership development" note="A community of contributors whose work has a natural place within Soullab, rather than an affiliate network.">
              <Table head={['Community', 'Potential opportunity']} rows={rm.partnerships} />
            </Section>

            <PhaseBand label="Phase IV · September – November 2027" title="Mature the ecosystem" />
            <Table head={['Strategic initiative', 'Intended result']} rows={rm.ecosystem} />

            <Section num="§10" title="Development and marketing alignment">
              <p className="max-w-3xl text-sm text-white/70">{rm.alignment}</p>
            </Section>

            <Section num="§11" title="Technical development dependencies" note={rm.dependenciesNote}>
              <Table
                head={['Capability', 'Priority', 'Marketing benefit']}
                rows={rm.dependencies.map(([cap, p, benefit]) => [
                  cap,
                  <span key={p} className={`rounded-full px-2 py-0.5 font-mono text-xs ${p === 'P0' ? 'bg-rose-400/15 text-rose-200' : p === 'P1' ? 'bg-amber-400/15 text-amber-200' : 'bg-white/10 text-white/60'}`}>{p}</span>,
                  benefit,
                ])}
              />
            </Section>

            <Section num="§12" title="Marketing Command Center" note="Every Studio starts unassessed. Statuses are shared planning notes; they do not authorize or activate campaigns. Each Studio's release is decided in its owner issue.">
              <div className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {[
                    ['Studio portfolios', rm.studios.length],
                    ['Campaigns marked active', counts.active ?? 0],
                    ['Preparing', counts.preparing ?? 0],
                    ['Unassessed', counts.unassessed ?? 0],
                  ].map(([k, v]) => (
                    <div key={k as string} className="rounded-lg bg-white/5 p-3">
                      <div className="text-2xl font-semibold tabular-nums">{v}</div>
                      <div className="text-xs text-white/50">{k}</div>
                    </div>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {rm.studios.map((s) => {
                    const v = statusOf(s.id);
                    const entry = shared.studios[s.id];
                    const opt = STATUS_OPTIONS.find((o) => o.value === v) ?? STATUS_OPTIONS[0];
                    return (
                      <div key={s.id} className="space-y-2">
                        <div className={`flex h-20 items-end justify-center rounded-t-full border border-b-0 pb-3 text-center text-sm font-medium ${opt.cls}`}>{s.name}</div>
                        <select
                          id={`studio-status-${s.id}`}
                          aria-label={`${s.name} planning status`}
                          value={v}
                          disabled={!canEdit || !!pending[`studio:${s.id}`]}
                          onChange={(e) => void save({ kind: 'studio', id: s.id, status: e.target.value as PlanningStatus })}
                          className="w-full rounded-md border border-white/10 bg-[#0d1117] px-2 py-1.5 text-xs text-white disabled:opacity-60"
                        >
                          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                        {entry && <div className="font-mono text-[10px] text-white/35">{who(entry)}</div>}
                        <div className="text-[11px] text-white/45">
                          {s.ownerIssue ? (
                            <a href={`https://github.com/Soullab/Sovereign/issues/${s.ownerIssue}`} target="_blank" rel="noreferrer" className="underline decoration-white/20 hover:text-white">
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
                <button type="button" onClick={() => void copyStatus()} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/70 hover:bg-white/5 hover:text-white">
                  <ClipboardCopy className="h-3.5 w-3.5" /> Export portfolio status
                </button>
              </div>
            </Section>

            <Section num="§13" title="How we evaluate the first year" note={rm.evaluationNote}>
              <Table head={['Dimension', 'Success indicator']} rows={rm.evaluation} />
            </Section>

            <section className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.02] px-6 py-12 text-center">
              <div className="font-mono text-xs uppercase tracking-widest text-white/40">§14 · Our North Star</div>
              <h2 className="text-3xl font-semibold tracking-tight">{rm.northStar.headline}</h2>
              <p className="text-white/60">{rm.northStar.subline}</p>
              {rm.northStar.lines.map((l) => <p key={l} className="mx-auto max-w-2xl text-sm text-white/65">{l}</p>)}
              <p className="mx-auto max-w-2xl font-medium text-teal-300">{rm.northStar.bridge}</p>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
