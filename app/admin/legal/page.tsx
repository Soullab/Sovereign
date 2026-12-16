/**
 * /admin/legal — Legal & Regulatory (founder ruling 2026-11-30).
 *
 * Server-rendered from lib/legal/obligationsRegistry.ts, so alerts are computed
 * at request time and nothing is shipped to the browser beyond this page.
 * Access: the /admin access-matrix rule (admin role). Public-safe content only;
 * details live in the founder's private owner record (#1985).
 */
import Link from 'next/link';
import { GAPS, HUMAN_ACTIONS, OBLIGATIONS, REGISTRY_VERSION, type Gap } from '@/lib/legal/obligationsRegistry';
import { computeLegalAlerts } from '@/lib/legal/legalAlerts';

export const dynamic = 'force-dynamic';

const REPO = 'https://github.com/Soullab/Sovereign/pull/';

const levelStyle: Record<string, string> = {
  critical: 'border-red-500/60 bg-red-950/40 text-red-100',
  warning: 'border-amber-500/60 bg-amber-950/40 text-amber-100',
  info: 'border-slate-600 bg-slate-900/60 text-slate-300',
};

const waitingLabel: Record<Gap['waitingOn'], string> = {
  jarvis: 'JARVIS',
  founder: 'You',
  class_a_reviewer: 'Class A reviewer',
  counsel: 'Counsel',
  clinician: 'Clinical advisor',
  owner: 'Owner',
};

export default function LegalRegulatoryPage() {
  const now = new Date();
  const alerts = computeLegalAlerts({ obligations: OBLIGATIONS, gaps: GAPS, humanActions: HUMAN_ACTIONS }, now);
  const waitingOnYou = GAPS.filter((g) => g.waitingOn === 'founder').length + HUMAN_ACTIONS.filter((h) => h.state !== 'DONE').length;

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 md:px-10">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link href="/admin" className="text-xs text-slate-400 hover:text-slate-200">← Admin</Link>
            <h1 className="mt-1 text-2xl font-semibold">Legal &amp; Regulatory</h1>
            <p className="text-sm text-slate-400">
              Registry {REGISTRY_VERSION} · not a legal opinion or compliance claim · details in your private owner record (#1985)
            </p>
          </div>
          <div className="flex gap-3 text-sm">
            <span data-testid="legal-alert-count" className="rounded-full bg-red-900/60 px-3 py-1">{alerts.filter((a) => a.level === 'critical').length} critical</span>
            <span className="rounded-full bg-slate-800 px-3 py-1">{waitingOnYou} waiting on you</span>
          </div>
        </header>

        <section aria-labelledby="alerts">
          <h2 id="alerts" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">Alerts</h2>
          {alerts.length === 0 ? (
            <p className="text-sm text-slate-400">No alerts.</p>
          ) : (
            <ul className="space-y-2">
              {alerts.map((a, i) => (
                <li key={`${a.itemId}-${i}`} data-testid="legal-alert" className={`rounded-lg border px-4 py-2 text-sm ${levelStyle[a.level]}`}>
                  <span className="mr-2 font-semibold uppercase">{a.level}</span>{a.message}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="actions">
          <h2 id="actions" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">Your actions</h2>
          <ul className="grid gap-3 md:grid-cols-3">
            {HUMAN_ACTIONS.map((h) => (
              <li key={h.id} className="rounded-lg border border-slate-700 bg-slate-900/60 p-4 text-sm">
                <div className="font-medium">{h.title}</div>
                <div className="mt-1 text-slate-400">Due {h.due ?? '—'} · unblocks {h.unblocks.join(', ')}</div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="gaps">
          <h2 id="gaps" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">Gaps and the work on them</h2>
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-900 text-slate-400">
                <tr>
                  <th className="px-3 py-2">ID</th><th className="px-3 py-2">Gap</th><th className="px-3 py-2">Severity</th>
                  <th className="px-3 py-2">State</th><th className="px-3 py-2">Waiting on</th><th className="px-3 py-2">PR</th>
                  <th className="px-3 py-2">Due</th><th className="px-3 py-2">Next step</th>
                </tr>
              </thead>
              <tbody>
                {GAPS.map((g) => (
                  <tr key={g.id} className="border-t border-slate-800 align-top">
                    <td className="px-3 py-2 font-mono text-xs">{g.id}</td>
                    <td className="px-3 py-2">{g.title}<div className="text-xs text-slate-500">{g.owner}</div></td>
                    <td className="px-3 py-2">{g.severity}</td>
                    <td className="px-3 py-2 font-mono text-xs">{g.state}</td>
                    <td className="px-3 py-2">{waitingLabel[g.waitingOn]}</td>
                    <td className="px-3 py-2">{g.prs.length ? g.prs.map((n) => <a key={n} href={REPO + n} className="mr-1 text-sky-300 hover:underline">#{n}</a>) : '—'}</td>
                    <td className="px-3 py-2">{g.due ?? '—'}</td>
                    <td className="px-3 py-2 text-slate-300">{g.nextStep}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="obligations">
          <h2 id="obligations" className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-300">Frameworks tracked</h2>
          <ul className="grid gap-2 md:grid-cols-2">
            {OBLIGATIONS.map((o) => (
              <li key={o.id} className="rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-sm">
                <div className="font-medium">{o.title}</div>
                <div className="text-xs text-slate-400">{o.jurisdiction} · {o.status.replace(/_/g, ' ')}{o.effective ? ` · effective ${o.effective}` : ''}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
