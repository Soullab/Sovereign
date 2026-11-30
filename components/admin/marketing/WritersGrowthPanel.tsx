'use client';

/**
 * Writer's Studio growth panel (MKT-CC-02 R1), shown on /admin/marketing-roadmap.
 *
 * Targets and observed counts are SHARED planning figures: saved on the server with who changed
 * them and when, version-checked so nobody overwrites a newer figure. No figures are bundled in
 * this file or anywhere in source (the repository is public); they come from the admin-guarded
 * API. Costs, compensation, debt and cash are deliberately absent: this panel is visible to the
 * operations role.
 */

import { useEffect, useMemo, useState } from 'react';
import { adminFetch } from '@/lib/admin/adminFetch';
import type { GrowthGroup, GrowthMetric, GrowthUnit } from '@/lib/marketing/writersGrowth';

type Entry = { version: string; changedAt: string; changedByRole: string | null; target: number | null; actual: number | null };

type Payload = {
  standing: { status: 'planning'; ruling: string; notice: string };
  metrics: GrowthMetric[];
  rhythm: { day: string; focus: string; deliverable: string }[];
  notTargets: string[];
  state: { metrics: Record<string, Entry> } | null;
  stateError: string | null;
  canEdit: boolean;
};

type Draft = { target: string; actual: string };

const API = '/api/admin/marketing-roadmap/growth';
const ROLE_LABEL: Record<string, string> = { founder: 'Founder', cto: 'CTO', operations: 'Operations' };
const GROUP_TITLE: Record<GrowthGroup, string> = {
  outcome: 'Outcomes',
  funnel: 'Funnel',
  channel: 'Channels · qualified visits per month',
};

function fmt(value: number | null, unit: GrowthUnit): string {
  if (value === null) return '—';
  if (unit === 'percent') return `${value}%`;
  if (unit === 'usd_per_month') return `$${value.toLocaleString()}/mo`;
  return value.toLocaleString();
}

function who(entry: Entry | undefined): string {
  if (!entry) return 'Not set';
  const role = entry.changedByRole ? ROLE_LABEL[entry.changedByRole] ?? entry.changedByRole : 'Someone';
  const when = new Date(entry.changedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `${role} · ${when}`;
}

/** Empty input clears the figure. Returns undefined for input that isn't a usable number. */
function parse(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

async function fetchGrowth(): Promise<Payload | 'forbidden'> {
  const res = await adminFetch(API, { cache: 'no-store' });
  if (res.status === 401 || res.status === 403) return 'forbidden';
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as Payload;
}

function toDraft(e: Entry | undefined): Draft {
  return { target: e?.target == null ? '' : String(e.target), actual: e?.actual == null ? '' : String(e.actual) };
}

export default function WritersGrowthPanel() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState('');
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState('');

  // State is set only in the promise callbacks, never synchronously inside the effect.
  useEffect(() => {
    let alive = true;
    fetchGrowth()
      .then((result) => {
        if (!alive) return;
        if (result === 'forbidden') {
          setLoadError('The growth panel is for founder, CTO and operations admins.');
          return;
        }
        const metrics = result.state?.metrics ?? {};
        setPayload(result);
        setEntries(metrics);
        setDrafts(Object.fromEntries(result.metrics.map((m) => [m.id, toDraft(metrics[m.id])])));
      })
      .catch(() => {
        if (alive) setLoadError('The growth panel could not be loaded just now. Reload the page to try again.');
      });
    return () => {
      alive = false;
    };
  }, []);

  const canEdit = !!payload?.canEdit && !!payload?.state;
  const price = entries['planning-price']?.target ?? null;
  const runRate = useMemo(() => {
    const target = entries['paying-members']?.target ?? null;
    const actual = entries['paying-members']?.actual ?? null;
    return {
      target: price !== null && target !== null ? price * target : null,
      actual: price !== null && actual !== null ? price * actual : null,
    };
  }, [entries, price]);

  const save = async (metric: GrowthMetric) => {
    const draft = drafts[metric.id] ?? { target: '', actual: '' };
    const target = parse(draft.target);
    const actual = parse(draft.actual);
    if (target === undefined || actual === undefined || (metric.unit === 'percent' && ((target ?? 0) > 100 || (actual ?? 0) > 100))) {
      setMessage(`${metric.label}: enter a number of zero or more${metric.unit === 'percent' ? ' and at most 100' : ''}, or leave it empty.`);
      return;
    }
    setPending((p) => ({ ...p, [metric.id]: true }));
    setMessage('');
    try {
      const res = await adminFetch(API, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: metric.id, target, actual, expectedVersion: entries[metric.id]?.version ?? null }),
      });
      const body = (await res.json().catch(() => ({}))) as { entry?: Entry; current?: Entry | null; error?: string };
      if (res.ok && body.entry) {
        setEntries((s) => ({ ...s, [metric.id]: body.entry as Entry }));
        setDrafts((d) => ({ ...d, [metric.id]: toDraft(body.entry) }));
      } else if (res.status === 409) {
        setEntries((s) => {
          const next = { ...s };
          if (body.current) next[metric.id] = body.current; else delete next[metric.id];
          return next;
        });
        setDrafts((d) => ({ ...d, [metric.id]: toDraft(body.current ?? undefined) }));
        setMessage(`${metric.label}: someone else changed this just now. Showing their figures; yours were not saved.`);
      } else {
        setMessage(body.error ?? `${metric.label}: the change could not be saved.`);
      }
    } catch {
      setMessage(`${metric.label}: the change could not be saved. Check your connection and try again.`);
    } finally {
      setPending((p) => {
        const next = { ...p };
        delete next[metric.id];
        return next;
      });
    }
  };

  if (loadError) {
    return <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{loadError}</p>;
  }
  if (!payload) return <p className="text-sm text-white/45">Opening the growth panel…</p>;

  const groups: GrowthGroup[] = ['outcome', 'funnel', 'channel'];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
        <div className="mb-1 font-semibold text-amber-300">{payload.standing.ruling}</div>
        {payload.standing.notice}
      </div>
      {payload.stateError && (
        <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">
          {payload.stateError} Figures below are not showing shared values, and changes are switched off until they load.
        </p>
      )}
      {!payload.stateError && !payload.canEdit && (
        <p className="rounded-xl border border-maia-navy-600/70 bg-maia-navy-850/70 p-4 text-sm text-white/70">
          You can read the growth figures but not change them: the shared admin password identifies no one. Sign in with your own admin account to make changes.
        </p>
      )}
      {message && <p className="rounded-xl border border-maia-navy-600/70 bg-maia-navy-850/70 p-3 text-sm text-white/80">{message}</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-maia-navy-700/70 bg-maia-navy-850/70 p-4">
          <div className="font-mono text-[11px] uppercase tracking-wider text-white/45">Run rate at target</div>
          <div className="mt-1 text-2xl font-semibold">{fmt(runRate.target, 'usd_per_month')}</div>
          <div className="text-xs text-white/50">Target paying writers × planning price. Gross, before fees and taxes.</div>
        </div>
        <div className="rounded-xl border border-maia-navy-700/70 bg-maia-navy-850/70 p-4">
          <div className="font-mono text-[11px] uppercase tracking-wider text-white/45">Run rate today</div>
          <div className="mt-1 text-2xl font-semibold">{fmt(runRate.actual, 'usd_per_month')}</div>
          <div className="text-xs text-white/50">Observed paying writers × planning price. Not revenue collected.</div>
        </div>
      </div>

      {groups.map((group) => (
        <div key={group} className="space-y-2">
          <h3 className="font-mono text-xs uppercase tracking-widest text-amber-300">{GROUP_TITLE[group]}</h3>
          <div className="overflow-x-auto rounded-xl border border-maia-navy-700/70">
            <table className="w-full text-left text-sm">
              <thead className="bg-maia-navy-850/70 font-mono text-[11px] uppercase tracking-wider text-white/45">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Measure</th>
                  <th className="px-4 py-2.5 font-medium">Target</th>
                  <th className="px-4 py-2.5 font-medium">Observed</th>
                  <th className="px-4 py-2.5 font-medium">Progress</th>
                  <th className="px-4 py-2.5 font-medium">Last change</th>
                </tr>
              </thead>
              <tbody>
                {payload.metrics.filter((m) => m.group === group).map((m) => {
                  const e = entries[m.id];
                  const d = drafts[m.id] ?? { target: '', actual: '' };
                  const dirty = d.target !== toDraft(e).target || d.actual !== toDraft(e).actual;
                  const progress = e?.target && e.actual !== null && m.unit !== 'percent' && m.unit !== 'usd_per_month'
                    ? `${Math.round((e.actual / e.target) * 100)}%`
                    : '—';
                  return (
                    <tr key={m.id} className="border-t border-maia-navy-700/70 align-top">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-white">{m.label}</div>
                        {m.note && <div className="text-xs text-white/45">{m.note}</div>}
                      </td>
                      {(['target', 'actual'] as const).map((field) => (
                        <td key={field} className="px-4 py-2.5">
                          {canEdit ? (
                            <input
                              type="number"
                              min={0}
                              max={m.unit === 'percent' ? 100 : undefined}
                              step="any"
                              inputMode="decimal"
                              aria-label={`${m.label} ${field === 'target' ? 'target' : 'observed'}`}
                              value={d[field]}
                              onChange={(ev) => setDrafts((all) => ({ ...all, [m.id]: { ...d, [field]: ev.target.value } }))}
                              className="w-28 rounded-md border border-maia-navy-600/70 bg-maia-navy-950/60 px-2 py-1 text-white"
                            />
                          ) : (
                            <span className="text-white/70">{fmt(e?.[field] ?? null, m.unit)}</span>
                          )}
                        </td>
                      ))}
                      <td className="px-4 py-2.5 text-white/70">{progress}</td>
                      <td className="px-4 py-2.5 text-xs text-white/50">
                        <div>{who(e)}</div>
                        {canEdit && dirty && (
                          <button
                            type="button"
                            disabled={!!pending[m.id]}
                            onClick={() => void save(m)}
                            className="mt-1 rounded-md bg-amber-400/20 px-2 py-1 text-xs font-medium text-amber-50 hover:bg-amber-400/30 disabled:opacity-50"
                          >
                            {pending[m.id] ? 'Saving…' : 'Save'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <div className="space-y-2">
        <h3 className="font-mono text-xs uppercase tracking-widest text-amber-300">Weekly rhythm</h3>
        <div className="overflow-x-auto rounded-xl border border-maia-navy-700/70">
          <table className="w-full text-left text-sm">
            <tbody>
              {payload.rhythm.map((r) => (
                <tr key={r.day} className="border-t border-maia-navy-700/70 first:border-t-0">
                  <td className="px-4 py-2.5 font-medium text-white">{r.day}</td>
                  <td className="px-4 py-2.5 text-white/70">{r.focus}</td>
                  <td className="px-4 py-2.5 text-white/70">{r.deliverable}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-white/50">
        Never targets: {payload.notTargets.join(' · ')}. These may be watched only for cost or harm, never optimized.
      </p>
    </div>
  );
}
