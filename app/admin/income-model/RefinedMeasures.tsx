'use client';

/**
 * WU-E2 (#2422, authorized by the founder 2026-12-11): the refined measures from
 * computeRefinedIncome (WU-E1) on the Income Model page.
 *
 * The refinement settings live on this page only: they are not saved with scenarios
 * and change no stored data. Results that are founder-only (REFINED_FOUNDER_ONLY_RESULTS,
 * MKT-D6/LCC-2) and the inputs that only feed them are shown to the founder alone.
 */
import { useMemo, useState } from 'react';
import {
  computeRefinedIncome,
  refinementProblem,
  type IncomeInputs,
  type IncomeRefinement,
} from '@/lib/marketing/incomeModel';

const money = (v: number) => `${v < 0 ? '−' : ''}$${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);
const count = (v: number) => Math.round(v).toLocaleString('en-US');

type Key =
  | 'costSanctuary' | 'costWritersStudio' | 'costOtherStudios' | 'costPractitioners'
  | 'overlapWritersStudio' | 'overlapOtherStudios' | 'overlapPractitioners'
  | 'optInWritersStudio' | 'optInOtherStudios' | 'optInPractitioners'
  | 'sanctuaryFixed' | 'compensation' | 'reservesPct' | 'reinvestPct';

type Field = { key: Key; label: string; hint?: string; prefix?: string; suffix?: string; step: number };
type Group = { title: string; note: string; founderOnly?: boolean; fields: Field[] };

const GROUPS: Group[] = [
  {
    title: 'Cost to serve, by service',
    note: 'Per person per month. Blank uses the cost to serve above.',
    fields: [
      { key: 'costSanctuary', label: 'Sanctuary / MAIA', prefix: '$', step: 0.5 },
      { key: 'costWritersStudio', label: "Writer's Studio", prefix: '$', step: 0.5 },
      { key: 'costOtherStudios', label: 'Other Studios', prefix: '$', step: 0.5 },
      { key: 'costPractitioners', label: 'Practitioners', prefix: '$', step: 0.5 },
    ],
  },
  {
    title: 'Also active members',
    note: 'How many of each offering’s subscribers are already counted in active members. They are counted as one person. Overlap above what is possible is bounded.',
    fields: [
      { key: 'overlapWritersStudio', label: "Writer's Studio", step: 1 },
      { key: 'overlapOtherStudios', label: 'Other Studios', step: 1 },
      { key: 'overlapPractitioners', label: 'Practitioners', step: 1 },
    ],
  },
  {
    title: 'Connected MAIA',
    note: 'Share of the other subscribers who have chosen to connect MAIA. MAIA is off in a Studio until the member opts in.',
    fields: [
      { key: 'optInWritersStudio', label: "Writer's Studio", suffix: '%', step: 5 },
      { key: 'optInOtherStudios', label: 'Other Studios', suffix: '%', step: 5 },
      { key: 'optInPractitioners', label: 'Practitioners', suffix: '%', step: 5 },
    ],
  },
  {
    title: 'Sustainability (founder only)',
    note: 'Only your view uses these. Reserves and reinvestment together cannot exceed 100%.',
    founderOnly: true,
    fields: [
      { key: 'sanctuaryFixed', label: 'Fixed costs carried by the Sanctuary', hint: 'Part of your fixed costs, not added to them', prefix: '$', step: 50 },
      { key: 'compensation', label: 'Team compensation', prefix: '$', step: 100 },
      { key: 'reservesPct', label: 'Reserves', hint: 'Of positive operating income', suffix: '%', step: 5 },
      { key: 'reinvestPct', label: 'Reinvestment', hint: 'Of positive operating income', suffix: '%', step: 5 },
    ],
  },
];

const FOUNDER_ONLY_KEYS = new Set<Key>(GROUPS.filter((g) => g.founderOnly).flatMap((g) => g.fields.map((f) => f.key)));

/** Page fields to a refinement. Blank means not set. Opt-in is entered as a percent. */
export function toRefinement(raw: Partial<Record<Key, string>>, founderView: boolean): IncomeRefinement {
  const n = (k: Key): number | undefined => {
    if (!founderView && FOUNDER_ONLY_KEYS.has(k)) return undefined;
    const s = raw[k]?.trim();
    if (!s) return undefined;
    return Number(s);
  };
  const share = (k: Key) => {
    const v = n(k);
    return v === undefined ? undefined : v / 100;
  };
  return {
    cost: { sanctuary: n('costSanctuary'), writersStudio: n('costWritersStudio'), otherStudios: n('costOtherStudios'), practitioners: n('costPractitioners') },
    overlap: { writersStudio: n('overlapWritersStudio'), otherStudios: n('overlapOtherStudios'), practitioners: n('overlapPractitioners') },
    maiaOptIn: { writersStudio: share('optInWritersStudio'), otherStudios: share('optInOtherStudios'), practitioners: share('optInPractitioners') },
    sanctuaryFixed: n('sanctuaryFixed'),
    compensation: n('compensation'),
    reservesPct: n('reservesPct'),
    reinvestPct: n('reinvestPct'),
  };
}

const ADJUSTED_LABEL: Record<string, string> = {
  'overlap.writersStudio': "Writer's Studio",
  'overlap.otherStudios': 'Other Studios',
  'overlap.practitioners': 'Practitioners',
};

export function RefinedMeasures({ inputs, founderView, full }: {
  /** Team arithmetic inputs (founder figures filled with 0 when unknown). */
  inputs: IncomeInputs;
  founderView: boolean;
  /** True when the founder's fixed costs are known, so founder-only results can be shown. */
  full: boolean;
}) {
  const [raw, setRaw] = useState<Partial<Record<Key, string>>>({});
  const refinement = useMemo(() => toRefinement(raw, founderView), [raw, founderView]);
  const problem = refinementProblem(refinement);
  const r = useMemo(() => (problem ? null : computeRefinedIncome(inputs, refinement)), [problem, inputs, refinement]);

  return (
    <details className="group space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-5">
      <summary className="cursor-pointer list-none text-sm font-semibold">
        Refined measures
        <span className="ml-2 text-xs font-normal text-white/45">
          People counted once, cost by service, named measures. Settings here are not saved.
        </span>
      </summary>

      <div className="mt-4 space-y-5">
        {GROUPS.filter((g) => founderView || !g.founderOnly).map((g) => (
          <fieldset key={g.title} className="space-y-2">
            <legend className="text-sm font-semibold">{g.title}</legend>
            <p className="text-xs text-white/45">{g.note}</p>
            {g.fields.map((f) => (
              <div key={f.key} className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3">
                <label htmlFor={`rf-${f.key}`} className="min-w-0 text-sm text-white/80">
                  {f.label}
                  {f.hint && <span className="block text-xs text-white/40">{f.hint}</span>}
                </label>
                <div className="flex items-center rounded-lg border border-white/10 bg-black/20 px-2 focus-within:border-teal-300">
                  {f.prefix && <span className="text-xs text-white/40">{f.prefix}</span>}
                  <input
                    id={`rf-${f.key}`}
                    type="number"
                    min={0}
                    max={f.suffix === '%' ? 100 : undefined}
                    step={f.step}
                    value={raw[f.key] ?? ''}
                    placeholder="not set"
                    onChange={(e) => setRaw((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className="w-full bg-transparent py-1.5 text-right text-sm tabular-nums text-white outline-none placeholder:text-white/30"
                  />
                  {f.suffix && <span className="text-xs text-white/40">{f.suffix}</span>}
                </div>
              </div>
            ))}
          </fieldset>
        ))}

        {problem && (
          <p role="alert" className="rounded-lg border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">
            These settings can’t be used: {problem}.
          </p>
        )}

        {r && (
          <>
            <table className="w-full text-sm">
              <tbody>
                <tr className="border-t border-white/10">
                  <td className="py-1.5 text-white/60">People served</td>
                  <td className="py-1.5 text-right tabular-nums">{r.peopleIsExact ? '' : 'up to '}{count(r.peopleUpperBound)}</td>
                </tr>
                <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Money in</td><td className="py-1.5 text-right tabular-nums">{money(r.gross)}</td></tr>
                <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Payment fees</td><td className="py-1.5 text-right tabular-nums">−{money(r.fees)}</td></tr>
                <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Serving: Sanctuary / MAIA</td><td className="py-1.5 text-right tabular-nums">−{money(r.variable.sanctuary)}</td></tr>
                <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Serving: Writer&rsquo;s Studio</td><td className="py-1.5 text-right tabular-nums">−{money(r.variable.writersStudio)}</td></tr>
                <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Serving: other Studios</td><td className="py-1.5 text-right tabular-nums">−{money(r.variable.otherStudios)}</td></tr>
                <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Serving: practitioners</td><td className="py-1.5 text-right tabular-nums">−{money(r.variable.practitioners)}</td></tr>
                <tr className="border-t border-white/20 font-semibold">
                  <td className="py-2">Contribution margin</td>
                  <td className="py-2 text-right tabular-nums">{money(r.contributionMargin)} <span className="font-normal text-white/50">({pct(r.contributionMarginRate)})</span></td>
                </tr>
                {founderView && (
                  <>
                    <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Operating income</td><td className="py-1.5 text-right tabular-nums">{full ? money(r.operatingIncome) : 'Unknown'}</td></tr>
                    <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Reserves</td><td className="py-1.5 text-right tabular-nums">{full ? `−${money(r.reserves)}` : 'Unknown'}</td></tr>
                    <tr className="border-t border-white/10"><td className="py-1.5 text-white/60">Reinvestment</td><td className="py-1.5 text-right tabular-nums">{full ? `−${money(r.reinvest)}` : 'Unknown'}</td></tr>
                    <tr className="border-t border-white/20 font-semibold"><td className="py-2">Available after them</td><td className="py-2 text-right tabular-nums">{full ? money(r.available) : 'Unknown'}</td></tr>
                  </>
                )}
              </tbody>
            </table>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="text-xl font-semibold tabular-nums">{money(r.netStewardship)}</div>
                <p className="mt-1 text-xs text-white/50">Stewardship after its payment fees</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="text-xl font-semibold tabular-nums">{pct(r.stewardCoverageVariable)}</div>
                <p className="mt-1 text-xs text-white/50">Sanctuary serving cost covered by stewardship, after fees</p>
              </div>
              {founderView && (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                  <div className="text-xl font-semibold tabular-nums">{r.stewardCoverageFull === null ? 'Set Sanctuary fixed costs' : pct(r.stewardCoverageFull)}</div>
                  <p className="mt-1 text-xs text-white/50">Sanctuary serving and fixed costs covered by stewardship, after fees (founder only)</p>
                </div>
              )}
            </div>

            {r.adjusted.length > 0 && (
              <p className="text-xs text-amber-200/80">
                Overlap was bounded to what is possible for: {r.adjusted.map((a) => ADJUSTED_LABEL[a] ?? a).join(', ')}.
              </p>
            )}
          </>
        )}

        <p className="text-xs text-white/45">
          Limitation: overlap between offerings outside the active-member pool is unknown. Someone in two Studios outside
          the pool is counted twice, so the number of people, and the Sanctuary cost when they have connected MAIA, may be
          overstated. All figures are assumptions, not measured costs.
        </p>
      </div>
    </details>
  );
}
