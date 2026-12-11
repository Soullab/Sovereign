'use client';

/**
 * Income Model (SOULLAB-MARKETING-01 #2422).
 *
 * A planning aid for the founder and operations: levers for each economy, the month
 * they produce, saved scenarios shared between admins, and production actuals beside
 * the plan. Not a forecast, a price decision or release authority.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Calculator, Map as MapIcon, RefreshCw, Save, Trash2 } from 'lucide-react';
import { adminFetch } from '@/lib/admin/adminFetch';
import {
  computeIncome,
  forTeamArithmetic,
  INCOME_INPUT_KEYS,
  isFounderFinanceKey,
  stewardsNeeded,
  writersStudioNeeded,
  type IncomeInputs,
  type IncomePreset,
  type ScenarioInputs,
} from '@/lib/marketing/incomeModel';
import type { Scenario } from '@/lib/marketing/incomeModelState';
import { RefinedMeasures } from './RefinedMeasures';
import type { Actual, IncomeActuals } from '@/lib/marketing/incomeActuals';

type Payload = {
  presets: IncomePreset[];
  scenarios: Scenario[] | null;
  scenariosError: string | null;
  actuals: IncomeActuals | null;
  actualsError: string | null;
  canEdit: boolean;
  role: string;
  /** LCC-2: true only for the founder. The server has already removed the figures otherwise. */
  founderFinance: boolean;
};

type Field = { key: keyof IncomeInputs; label: string; hint?: string; prefix?: string; suffix?: string; step: number; tag?: string };
type Group = { title: string; color?: string; note?: string; founderOnly?: boolean; fields: Field[] };

const GROUPS: Group[] = [
  {
    title: 'What you need',
    founderOnly: true,
    note: 'Only you see this section and the results worked out from it.',
    fields: [
      { key: 'goal', label: 'Monthly income goal', hint: 'before tax', prefix: '$', step: 500 },
      { key: 'fixed', label: 'Fixed running costs / month', hint: 'hosting, tools, email, support', prefix: '$', step: 100 },
      { key: 'invest', label: 'Already invested', hint: 'to measure payback', prefix: '$', step: 10000 },
    ],
  },
  {
    title: 'Free community and stewardship',
    color: 'bg-teal-400',
    note: 'Free members cost money to serve. Stewards give voluntarily and get nothing extra in MAIA (MKT-D5).',
    fields: [
      { key: 'free', label: 'Active free members', step: 10 },
      { key: 'rate', label: 'Share who become stewards', hint: 'free platforms often see low single digits', suffix: '%', step: 0.5, tag: 'assumption' },
      { key: 'gift', label: 'Average stewardship / month', hint: 'canon range $19–$99', prefix: '$', step: 1 },
      { key: 'cpm', label: 'Cost to serve one active member / month', hint: 'Console spend ÷ active members', prefix: '$', step: 0.5, tag: 'not yet measured' },
    ],
  },
  {
    title: "Writer's Studio",
    color: 'bg-indigo-400',
    note: 'The first paid offering (MKT-D4). Its price has not been decided.',
    fields: [
      { key: 'ws', label: 'Subscribers', step: 5 },
      { key: 'wsp', label: 'Price / month', prefix: '$', step: 1, tag: 'undecided' },
    ],
  },
  {
    title: 'Other Studios',
    color: 'bg-fuchsia-400',
    note: 'Astrology, Sound and Guide, each its own later decision.',
    fields: [
      { key: 'os', label: 'Subscribers, all other Studios', step: 5 },
      { key: 'osp', label: 'Average price / month', prefix: '$', step: 1, tag: 'undecided' },
    ],
  },
  {
    title: 'Practitioners',
    color: 'bg-amber-400',
    note: 'Therapists, coaches and teachers using Soullab with clients.',
    fields: [
      { key: 'pr', label: 'Practitioners', step: 1 },
      { key: 'prp', label: 'Price / month', prefix: '$', step: 1, tag: 'undecided' },
    ],
  },
  {
    title: 'Payment fees',
    fields: [
      { key: 'feep', label: 'Card processing, percent', hint: 'check your Stripe rate', suffix: '%', step: 0.1 },
      { key: 'feef', label: 'Card processing, per payment', prefix: '$', step: 0.05 },
    ],
  },
];

const money = (v: number) => `${v < 0 ? '−' : ''}$${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
const needed = (n: number) => (n === Infinity ? 'Not reachable' : n === 0 ? 'Already there' : n.toLocaleString('en-US'));
const sameInputs = (a: ScenarioInputs, b: ScenarioInputs) => INCOME_INPUT_KEYS.every((k) => a[k] === b[k]);
const payback = (m: number | null) => (m === null ? 'Not yet' : m < 24 ? `${Math.ceil(m)} months` : `${(m / 12).toFixed(1)} years`);

export default function IncomeModelAdminPage() {
  const router = useRouter();
  const [payload, setPayload] = useState<Payload | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [inputs, setInputs] = useState<ScenarioInputs | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null); // saved scenario id, or preset id prefixed "preset:"
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Initial phase is already 'loading'; Refresh sets it before calling load.
  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/income-model', { cache: 'no-store' });
      if (res.status === 401) {
        router.push('/admin');
        return;
      }
      if (res.status === 403) {
        throw new Error('This page is for founder, CTO and operations admins. Sign in with your own account in one of those roles. The shared admin password is not accepted here.');
      }
      if (!res.ok) throw new Error(`The model could not be loaded (${res.status}).`);
      const data = (await res.json()) as Payload;
      setPayload(data);
      setInputs((cur) => cur ?? data.presets[0].inputs);
      setActiveId((cur) => cur ?? `preset:${data.presets[0].id}`);
      setPhase('ready');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The model could not be loaded.');
      setPhase('error');
    }
  }, [router]);

  useEffect(() => {
    // Fetch-on-mount: state is set only after the request resolves (same as /admin/marketing-roadmap).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const scenarios = useMemo(() => payload?.scenarios ?? [], [payload]);
  const activeScenario = scenarios.find((s) => s.id === activeId) ?? null;
  const dirty = activeScenario && inputs
    ? !sameInputs(activeScenario.inputs, inputs) || activeScenario.name !== name.trim() || activeScenario.note !== note.trim()
    : false;
  // Team results never depend on the founder figures; founder-only results are shown
  // only when the figure they need is known (see `full` below).
  const result = useMemo(() => (inputs ? computeIncome(forTeamArithmetic(inputs)) : null), [inputs]);
  const founderView = payload?.founderFinance === true;
  // Founder-only results need fixed costs; goal and invest are checked where used.
  const full = founderView && inputs?.fixed !== undefined;

  function choosePreset(p: IncomePreset) {
    setInputs(p.inputs);
    setActiveId(`preset:${p.id}`);
    setName('');
    setNote('');
    setConfirmDelete(false);
    setMessage(null);
  }

  function chooseScenario(s: Scenario) {
    setInputs(s.inputs);
    setActiveId(s.id);
    setName(s.name);
    setNote(s.note);
    setConfirmDelete(false);
    setMessage(null);
  }

  function setField(key: keyof IncomeInputs, raw: string) {
    const v = parseFloat(raw);
    setInputs((cur) => {
      if (!cur) return cur;
      // A cleared founder figure is unknown, not zero.
      if (isFounderFinanceKey(key) && (raw.trim() === '' || !Number.isFinite(v) || v < 0)) {
        const next = { ...cur };
        delete next[key];
        return next;
      }
      return { ...cur, [key]: Number.isFinite(v) && v >= 0 ? v : 0 };
    });
  }

  async function write(method: 'POST' | 'PUT' | 'DELETE', body: Record<string, unknown>) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await adminFetch('/api/admin/income-model', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { scenario?: Scenario; error?: string };
      if (!res.ok) {
        setMessage({ kind: 'error', text: data.error ?? 'That did not save.' });
        if (res.status === 409) setMessage({ kind: 'error', text: `${data.error} Refresh to see their version.` });
        return null;
      }
      return data.scenario ?? null;
    } catch {
      setMessage({ kind: 'error', text: 'That did not save. Check your connection and try again.' });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function saveNew() {
    if (!inputs) return;
    const saved = await write('POST', { name, note, inputs });
    if (!saved) return;
    setPayload((p) => (p ? { ...p, scenarios: [...(p.scenarios ?? []), saved] } : p));
    setActiveId(saved.id);
    setMessage({ kind: 'ok', text: `Saved “${saved.name}”.` });
  }

  async function saveChanges() {
    if (!inputs || !activeScenario) return;
    const saved = await write('PUT', { id: activeScenario.id, expectedVersion: activeScenario.version, name, note, inputs });
    if (!saved) return;
    setPayload((p) => (p ? { ...p, scenarios: (p.scenarios ?? []).map((s) => (s.id === saved.id ? saved : s)) } : p));
    setMessage({ kind: 'ok', text: `Updated “${saved.name}”.` });
  }

  async function remove() {
    if (!activeScenario) return;
    const gone = await write('DELETE', { id: activeScenario.id, expectedVersion: activeScenario.version });
    setConfirmDelete(false);
    if (!gone) return;
    setPayload((p) => (p ? { ...p, scenarios: (p.scenarios ?? []).filter((s) => s.id !== gone.id) } : p));
    setActiveId(null);
    setName('');
    setNote('');
    setMessage({ kind: 'ok', text: `Deleted “${gone.name}”.` });
  }

  function applyActual(a: Actual) {
    if (!a.input || a.value === null) return;
    setInputs((cur) => (cur ? { ...cur, [a.input as keyof IncomeInputs]: a.value as number } : cur));
    setMessage({ kind: 'ok', text: `${a.label}: ${a.value.toLocaleString('en-US')} is now in the model.` });
  }

  const state = !result || !inputs || !full
    ? null
    : result.net < 0
      ? { text: 'Soullab loses money at these settings.', cls: 'text-rose-300' }
      : inputs.goal === undefined || inputs.goal === 0
        ? { text: 'Covers its costs.', cls: 'text-emerald-300' }
        : result.net < inputs.goal
          ? { text: 'Covers its costs, but not yet your income.', cls: 'text-amber-300' }
          : { text: 'Meets your income goal.', cls: 'text-emerald-300' };

  const streams = result
    ? [
        { label: 'Stewardship', value: result.revenue.stewardship, cls: 'bg-teal-400' },
        { label: "Writer's Studio", value: result.revenue.writersStudio, cls: 'bg-indigo-400' },
        { label: 'Other Studios', value: result.revenue.otherStudios, cls: 'bg-fuchsia-400' },
        { label: 'Practitioners', value: result.revenue.practitioners, cls: 'bg-amber-400' },
        full
          ? { label: 'Costs and fees', value: result.costs, cls: 'bg-white/30' }
          : { label: 'Serving and fees', value: result.serve + result.fees, cls: 'bg-white/30' },
      ]
    : [];
  const goalSet = founderView && inputs?.goal !== undefined && inputs.goal > 0;
  const streamMax = Math.max(1, ...streams.map((s) => s.value));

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
                <Calculator className="h-5 w-5 text-teal-300" />
                <h1 className="text-lg font-semibold tracking-tight">Income Model</h1>
              </div>
              <p className="mt-0.5 text-xs text-white/40">Planning aid · not a forecast or a price decision</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => router.push('/admin/marketing-roadmap')}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <MapIcon className="h-3.5 w-3.5" />
              Marketing Roadmap
            </button>
            <button
              type="button"
              onClick={() => {
                setPhase('loading');
                void load();
              }}
              className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-10 px-6 py-10">
        {phase === 'loading' && !payload && <p className="text-sm text-white/45">Opening the model…</p>}
        {phase === 'error' && <p className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>}

        {payload && inputs && result && (
          <>
            <section className="space-y-4">
              <p className="max-w-3xl text-sm text-white/60">
                Move the levers to see what a month looks like. Start from an example or a saved scenario, compare plans,
                and pull real numbers in from the actuals as they arrive. Studio and practitioner prices are placeholders
                until they are decided.
              </p>

              <div className="space-y-2">
                <div className="font-mono text-[11px] uppercase tracking-wider text-white/45">Examples</div>
                <div className="flex flex-wrap gap-2">
                  {payload.presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => choosePreset(p)}
                      aria-pressed={activeId === `preset:${p.id}`}
                      className={`rounded-full border px-3 py-1.5 text-xs transition ${
                        activeId === `preset:${p.id}` ? 'border-teal-300 bg-teal-300 text-[#0d1117]' : 'border-white/15 text-white/70 hover:bg-white/5'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-mono text-[11px] uppercase tracking-wider text-white/45">Saved scenarios</div>
                {payload.scenariosError && <p className="text-sm text-rose-200">{payload.scenariosError}</p>}
                {!payload.scenariosError && scenarios.length === 0 && (
                  <p className="text-sm text-white/45">None yet. Adjust the levers, name the plan below and save it.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {scenarios.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => chooseScenario(s)}
                      aria-pressed={activeId === s.id}
                      className={`rounded-full border px-3 py-1.5 text-xs transition ${
                        activeId === s.id ? 'border-amber-300 bg-amber-300 text-[#0d1117]' : 'border-white/15 text-white/70 hover:bg-white/5'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
              <section aria-label="Assumptions" className="space-y-6 rounded-xl border border-white/10 bg-white/[0.02] p-5">
                {GROUPS.filter((g) => founderView || !g.founderOnly).map((g) => (
                  <fieldset key={g.title} className="space-y-3">
                    <legend className="flex items-center gap-2 text-sm font-semibold">
                      {g.color && <span className={`inline-block h-2.5 w-2.5 rounded-full ${g.color}`} />}
                      {g.title}
                    </legend>
                    {g.note && <p className="text-xs text-white/45">{g.note}</p>}
                    {g.fields.map((f) => (
                      <div key={f.key} className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3">
                        <label htmlFor={`in-${f.key}`} className="min-w-0 text-sm text-white/80">
                          {f.label}
                          {f.tag && (
                            <span className="ml-2 rounded-full bg-amber-400/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-amber-200">
                              {f.tag}
                            </span>
                          )}
                          {f.hint && <span className="block text-xs text-white/40">{f.hint}</span>}
                        </label>
                        <div className="flex items-center rounded-lg border border-white/10 bg-black/20 px-2 focus-within:border-teal-300">
                          {f.prefix && <span className="text-xs text-white/40">{f.prefix}</span>}
                          <input
                            id={`in-${f.key}`}
                            type="number"
                            min={0}
                            step={f.step}
                            value={inputs[f.key] ?? ''}
                            placeholder={isFounderFinanceKey(f.key) ? 'not set' : undefined}
                            onChange={(e) => setField(f.key, e.target.value)}
                            className="w-full bg-transparent py-1.5 text-right text-sm tabular-nums text-white outline-none placeholder:text-white/30"
                          />
                          {f.suffix && <span className="text-xs text-white/40">{f.suffix}</span>}
                        </div>
                      </div>
                    ))}
                  </fieldset>
                ))}
              </section>

              <section aria-label="Results" className="space-y-6">
                <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-5">
                  {founderView ? (
                    <>
                      <div className="text-xs text-white/50">Left for you each month, after costs and fees</div>
                      <div className="text-4xl font-semibold tabular-nums">{full ? money(result.net) : 'Unknown'}</div>
                      {!full && <div className="text-sm text-amber-200">Set fixed running costs to see what is left.</div>}
                      {state && <div className={`text-sm font-medium ${state.cls}`}>{state.text}</div>}
                      <div className="h-2.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                        <div
                          className="h-full rounded-full bg-teal-300 transition-all motion-reduce:transition-none"
                          style={{ width: `${full && goalSet ? Math.max(0, Math.min(100, (result.goalShare ?? 0) * 100)) : 0}%` }}
                        />
                      </div>
                      <div className="text-xs tabular-nums text-white/45">
                        {!goalSet ? 'Set an income goal' : !full ? 'Share of goal unknown' : `${pct(result.goalShare)} of your ${money(inputs.goal ?? 0)} goal`}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-xs text-white/50">Money in each month</div>
                      <div className="text-4xl font-semibold tabular-nums">{money(result.gross)}</div>
                      <div className="text-xs text-white/45">
                        The founder&rsquo;s own figures (income goal, fixed costs, amount invested) and what is left after them
                        are shown to the founder only.
                      </div>
                    </>
                  )}

                  <div className="space-y-2 pt-2">
                    {streams.map((s) => (
                      <div key={s.label} className="grid grid-cols-[8.5rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-sm">
                        <span className="text-white/70">{s.label}</span>
                        <span className="h-3 overflow-hidden rounded bg-white/5">
                          <span className={`block h-full ${s.cls}`} style={{ width: `${(s.value / streamMax) * 100}%` }} />
                        </span>
                        <span className="text-right font-medium tabular-nums">{money(s.value)}</span>
                      </div>
                    ))}
                  </div>

                  <table className="w-full text-sm">
                    <tbody className="tabular-nums">
                      <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Stewards</td><td className="py-1.5 text-right">{Math.round(result.stewards).toLocaleString('en-US')} people</td></tr>
                      <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Money in</td><td className="py-1.5 text-right">{money(result.gross)}</td></tr>
                      <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Serving members (MAIA usage)</td><td className="py-1.5 text-right">−{money(result.serve)}</td></tr>
                      {founderView && (
                        <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Fixed running costs</td><td className="py-1.5 text-right">{inputs.fixed === undefined ? 'Unknown' : `−${money(inputs.fixed)}`}</td></tr>
                      )}
                      <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Payment fees</td><td className="py-1.5 text-right">−{money(result.fees)}</td></tr>
                      {founderView && (
                        <tr className="border-t border-white/20 font-semibold"><td className="py-2">Left for you</td><td className="py-2 text-right">{full ? money(result.net) : 'Unknown'}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[
                    ...(founderView
                      ? [
                          { v: full && goalSet ? needed(writersStudioNeeded(forTeamArithmetic(inputs))) : 'Unknown', t: "Writer's Studio subscribers to reach your goal, everything else as set" },
                          { v: full && goalSet ? needed(stewardsNeeded(forTeamArithmetic(inputs))) : 'Unknown', t: 'Stewards to reach your goal, everything else as set' },
                        ]
                      : []),
                    { v: pct(result.stewardCoverage), t: "Share of free members' cost covered by stewardship" },
                    ...(founderView
                      ? [{
                          v: !full || inputs.goal === undefined || inputs.invest === undefined ? 'Unknown' : inputs.invest > 0 ? payback(result.paybackMonths) : '—',
                          t: 'Time to earn back what you invested, from money above your goal',
                        }]
                      : []),
                  ].map((x) => (
                    <div key={x.t} className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                      <div className="text-xl font-semibold tabular-nums">{x.v}</div>
                      <p className="mt-1 text-xs text-white/50">{x.t}</p>
                    </div>
                  ))}
                </div>

                <RefinedMeasures inputs={forTeamArithmetic(inputs)} founderView={founderView} full={full} />

                <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-5">
                  <h2 className="text-sm font-semibold">Save this plan</h2>
                  {!payload.canEdit && (
                    <p className="text-xs text-white/50">Sign in with your own admin account to save. The shared password can view only.</p>
                  )}
                  <label htmlFor="scenario-name" className="block text-xs text-white/50">Name</label>
                  <input
                    id="scenario-name"
                    value={name}
                    maxLength={80}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Writer's Studio at $29, spring launch"
                    className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-teal-300"
                  />
                  <label htmlFor="scenario-note" className="block text-xs text-white/50">Note (optional)</label>
                  <textarea
                    id="scenario-note"
                    value={note}
                    maxLength={1000}
                    rows={2}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="What this plan assumes, or what would have to be true"
                    className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-teal-300"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!payload.canEdit || busy || !name.trim()}
                      onClick={() => void saveNew()}
                      className="flex items-center gap-2 rounded-lg bg-teal-300 px-3 py-2 text-xs font-medium text-[#0d1117] transition disabled:opacity-40"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save as new scenario
                    </button>
                    {activeScenario && (
                      <button
                        type="button"
                        disabled={!payload.canEdit || busy || !dirty || !name.trim()}
                        onClick={() => void saveChanges()}
                        className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white/80 transition hover:bg-white/5 disabled:opacity-40"
                      >
                        Save changes to “{activeScenario.name}”
                      </button>
                    )}
                    {activeScenario && !founderView && (
                      <span className="text-xs text-white/40">Only the founder can delete saved scenarios.</span>
                    )}
                    {activeScenario && founderView && !confirmDelete && (
                      <button
                        type="button"
                        disabled={!payload.canEdit || busy}
                        onClick={() => setConfirmDelete(true)}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-rose-300 transition hover:bg-rose-400/10 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                    {activeScenario && founderView && confirmDelete && (
                      <span className="flex items-center gap-2 text-xs">
                        <span className="text-white/60">Delete “{activeScenario.name}” for everyone?</span>
                        <button type="button" disabled={busy} onClick={() => void remove()} className="rounded-lg bg-rose-400/80 px-3 py-1.5 font-medium text-[#0d1117]">
                          Delete
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg px-3 py-1.5 text-white/60 hover:bg-white/5">
                          Keep it
                        </button>
                      </span>
                    )}
                  </div>
                  {message && (
                    <p role="status" className={`text-xs ${message.kind === 'ok' ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {message.text}
                    </p>
                  )}
                </div>
              </section>
            </div>

            <section className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-xl font-semibold tracking-tight">Actuals</h2>
                <p className="max-w-3xl text-sm text-white/55">
                  What production shows right now, as totals only: no member names, ids or conversations. Where a figure
                  matches a lever, you can pull it into the model.
                  {payload.actuals && ` Last ${payload.actuals.windowDays} days where noted · read ${new Date(payload.actuals.asOf).toLocaleString()}.`}
                </p>
              </div>
              {payload.actualsError && <p className="text-sm text-rose-200">{payload.actualsError}</p>}
              {payload.actuals && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {payload.actuals.items.map((a) => (
                    <div key={a.key} className="flex flex-col gap-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                      <div className="text-xs text-white/55">{a.label}</div>
                      {a.status === 'measured' ? (
                        <div className="text-2xl font-semibold tabular-nums">{a.value?.toLocaleString('en-US')}</div>
                      ) : (
                        <div className={`text-sm font-medium ${a.status === 'unavailable' ? 'text-rose-300' : 'text-amber-200'}`}>
                          {a.status === 'unavailable' ? 'Unavailable' : 'Not yet measured'}
                        </div>
                      )}
                      <p className="text-xs text-white/40">{a.source}</p>
                      {a.note && <p className="text-xs text-white/40">{a.note}</p>}
                      {a.input && a.status === 'measured' && (
                        <button
                          type="button"
                          onClick={() => applyActual(a)}
                          className="mt-1 self-start rounded-lg border border-white/15 px-2.5 py-1 text-xs text-white/75 transition hover:bg-white/5"
                        >
                          Use in model
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {scenarios.length > 0 && (
              <section className="space-y-4">
                <div className="space-y-1">
                  <h2 className="text-xl font-semibold tracking-tight">Compare saved scenarios</h2>
                  <p className="max-w-3xl text-sm text-white/55">Each plan worked through the same arithmetic.</p>
                </div>
                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-white/[0.04] font-mono text-[11px] uppercase tracking-wider text-white/45">
                      <tr>
                        {(founderView
                          ? ['Scenario', 'Money in', 'Left for you', 'Of goal', 'Stewardship covers free cost', 'Payback']
                          : ['Scenario', 'Money in', 'Serving and fees', 'Stewardship covers free cost']
                        ).map((h) => (
                          <th key={h} className="px-4 py-2.5 font-medium">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {scenarios.map((s) => {
                        const r = computeIncome(forTeamArithmetic(s.inputs));
                        const sFull = founderView && s.inputs.fixed !== undefined;
                        const sGoal = sFull && s.inputs.goal !== undefined && s.inputs.goal > 0;
                        return (
                          <tr key={s.id} className="border-t border-white/10">
                            <td className="px-4 py-2.5 font-medium">
                              <button type="button" onClick={() => chooseScenario(s)} className="text-left hover:text-teal-300">
                                {s.name}
                              </button>
                              {s.note && <span className="block text-xs font-normal text-white/40">{s.note}</span>}
                            </td>
                            <td className="px-4 py-2.5 text-white/70">{money(r.gross)}</td>
                            {founderView ? (
                              <>
                                <td className={`px-4 py-2.5 ${sFull && r.net < 0 ? 'text-rose-300' : 'text-white/90'}`}>{sFull ? money(r.net) : 'Unknown'}</td>
                                <td className="px-4 py-2.5 text-white/70">
                                  {sGoal ? pct(r.goalShare) : sFull && s.inputs.goal === 0 ? '—' : 'Unknown'}
                                </td>
                                <td className="px-4 py-2.5 text-white/70">{pct(r.stewardCoverage)}</td>
                                <td className="px-4 py-2.5 text-white/70">
                                  {!sFull || s.inputs.goal === undefined || s.inputs.invest === undefined ? 'Unknown' : s.inputs.invest > 0 ? payback(r.paybackMonths) : '—'}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-4 py-2.5 text-white/70">−{money(r.serve + r.fees)}</td>
                                <td className="px-4 py-2.5 text-white/70">{pct(r.stewardCoverage)}</td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <p className="max-w-3xl border-t border-white/10 pt-6 text-xs text-white/40">
              Planning notes only. A saved scenario is not a price decision, a forecast or release authority, which stays with
              each Studio&rsquo;s owner issue. Taxes, refunds and your own time are not included. This is a planning aid, not
              financial, tax or legal advice.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
