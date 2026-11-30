'use client';

/**
 * MKT-CC-03 — the plain-language guide at the top of /admin/marketing-roadmap.
 *
 * For a founder working with marketers rather than being one: plain sentences first,
 * marketing terms explained where they appear, a chart with a one-line reading, and the
 * open decisions pointed to their owner records (never recorded here).
 *
 * Reads the shared MKT-CC-01 state passed in by the page. Ticking a task goes through the
 * page's own `onToggleTask` (the existing versioned PATCH), so there is one write path.
 */

import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { adminFetch } from '@/lib/admin/adminFetch';
import { deriveGuide, type GuideTask, type SharedStudios, type SharedTasks } from '@/lib/marketing/fieldGuide';
import type { StrategicRoadmap } from '@/lib/marketing/strategicRoadmap2027';

type Gate = { id: string; title: string; question: string; status: string };

const STATUS_CLS: Record<string, string> = {
  unassessed: 'border-maia-navy-600/70 bg-maia-navy-850/70',
  preparing: 'border-amber-400/50 bg-amber-400/10',
  ready: 'border-sky-400/50 bg-sky-400/10',
  active: 'border-emerald-400/50 bg-emerald-400/10',
  held: 'border-rose-400/50 bg-rose-400/10',
};
const STATUS_LABEL: Record<string, string> = {
  unassessed: 'Unassessed', preparing: 'Preparing', ready: 'Ready for gate review', active: 'Marked active', held: 'Held',
};
const GATE_DOT: Record<string, string> = { green: 'bg-emerald-400', amber: 'bg-amber-400', red: 'bg-rose-400', grey: 'bg-white/25' };
const ISSUE_URL = (n: number) => `https://github.com/Soullab/Sovereign/issues/${n}`;
const short = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Block({ title, plain, children }: { title: string; plain: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-maia-navy-700/70 bg-maia-navy-850/70 p-5">
      <div className="space-y-1">
        <h2 className="font-cinzel text-lg font-semibold tracking-tight">{title}</h2>
        <p className="max-w-3xl text-sm text-white/55">{plain}</p>
      </div>
      {children}
    </section>
  );
}

export function MarketingFieldGuide({
  roadmap,
  tasks,
  studios,
  canEdit,
  pending,
  onToggleTask,
}: {
  roadmap: StrategicRoadmap;
  tasks: SharedTasks;
  studios: SharedStudios;
  canEdit: boolean;
  pending: Record<string, boolean>;
  onToggleTask: (id: string, done: boolean) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [gates, setGates] = useState<Gate[] | null | 'loading'>('loading');

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60 * 60 * 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let live = true;
    adminFetch('/api/admin/writers-studio/evidence', { cache: 'no-store' })
      .then(async (r) => (r.ok ? ((await r.json()) as { gates?: Gate[] }).gates ?? null : null))
      .catch(() => null)
      .then((g) => { if (live) setGates(g); });
    return () => { live = false; };
  }, []);

  const g = useMemo(() => deriveGuide(roadmap, tasks, studios, now), [roadmap, tasks, studios, now]);
  const glossary = roadmap.guide.glossary;
  const term = (word: string) => {
    const hit = glossary.find((x) => x.term.toLowerCase() === word.toLowerCase());
    return hit ? <span className="cursor-help border-b border-dotted border-white/40" title={hit.meaning}>{word}</span> : word;
  };

  const TaskRow = ({ t }: { t: GuideTask }) => (
    <label htmlFor={`guide-task-${t.id}`} className="flex cursor-pointer items-start gap-2.5 text-sm leading-snug">
      <input
        id={`guide-task-${t.id}`}
        type="checkbox"
        checked={t.done}
        disabled={!canEdit || !!pending[`task:${t.id}`]}
        onChange={(e) => onToggleTask(t.id, e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-teal-400"
      />
      <span className={t.done ? 'text-white/40 line-through' : 'text-white/85'}>
        {t.text}
        {t.draft && <span className="ml-1.5 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-200">draft</span>}
      </span>
    </label>
  );

  return (
    <div className="space-y-6">
      {/* Where we are */}
      <section className="space-y-4 rounded-2xl border border-amber-400/25 bg-maia-navy-850/80 p-5">
        <h2 className="font-cinzel text-lg font-semibold tracking-tight">Where we are</h2>
        <ul className="space-y-1.5 text-[15px] leading-relaxed text-white/90">
          {g.summary.map((s) => <li key={s}>{s}</li>)}
        </ul>
        <div className="space-y-1.5 pt-1">
          <div className="relative h-8 overflow-hidden rounded-lg border border-maia-navy-700/70 text-[11px]">
            <div className="absolute inset-0 grid grid-cols-4">
              {roadmap.phases.map((p, i) => (
                <div key={p.id} className={`flex items-center px-2 ${['bg-teal-400/15', 'bg-sky-400/10', 'bg-amber-400/10', 'bg-indigo-300/10'][i]}`}>
                  <span className="truncate text-white/70">{p.id} · {p.name} <span className="text-white/40">{p.period}</span></span>
                </div>
              ))}
            </div>
            <div className="absolute inset-y-0 w-0.5 bg-white" style={{ left: `${g.yearFraction * 100}%` }} aria-hidden="true" />
          </div>
          <div className="flex justify-between font-mono text-[10px] text-white/40"><span>Dec 2026</span><span>White line = today</span><span>Nov 2027</span></div>
        </div>
      </section>

      {/* What needs you */}
      <Block
        title={`What needs your decision (${roadmap.guide.openQuestions.length})`}
        plain={`These are the open questions on the marketing owner record as of ${short(roadmap.guide.openQuestionsAsOf)}. Each one is decided and recorded on its issue, not on this page. Marketing can prepare around them but cannot act on them until they are ruled.`}
      >
        <ul className="space-y-2">
          {roadmap.guide.openQuestions.map((q) => (
            <li key={q.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-maia-navy-700/70 p-3.5">
              <span className="max-w-3xl text-[15px] text-white/90">{q.question}</span>
              <a href={ISSUE_URL(q.issue)} target="_blank" rel="noreferrer" className="shrink-0 rounded-full bg-amber-400/15 px-2.5 py-0.5 text-xs text-amber-200 hover:bg-amber-400/25">
                {q.where} ↗
              </a>
            </li>
          ))}
        </ul>
      </Block>

      {/* This week */}
      <Block
        title={g.current ? `This week: ${g.current.month} week ${g.current.week}, ${g.current.title}` : g.position === 'before' ? 'First week: starts 1 December' : 'The 90-day plan has ended'}
        plain="What the marketing team should be working on now. A tick here is the same shared tick as in the full plan below, saved under the name of whoever made it."
      >
        <div className="grid gap-5 md:grid-cols-3">
          <div className="space-y-2 md:col-span-2">
            {g.thisWeek.length ? g.thisWeek.map((t) => <TaskRow key={t.id} t={t} />) : <p className="text-sm text-white/50">No tasks this week.</p>}
          </div>
          <div className="space-y-4 text-sm">
            <div>
              <div className="mb-1.5 font-mono text-[11px] uppercase tracking-wider text-rose-300/80">Overdue ({g.overdue.length})</div>
              {g.overdue.length ? <div className="space-y-2">{g.overdue.slice(0, 6).map((t) => <TaskRow key={t.id} t={t} />)}</div> : <p className="text-white/45">Nothing is overdue.</p>}
              {g.overdue.length > 6 && <p className="mt-1 text-xs text-white/40">and {g.overdue.length - 6} more in the full plan below.</p>}
            </div>
            {g.nextWeek.length > 0 && (
              <div>
                <div className="mb-1 font-mono text-[11px] uppercase tracking-wider text-white/40">Coming next: {g.nextWeek[0].weekTitle}</div>
                <ul className="space-y-0.5 text-white/55">{g.nextWeek.map((t) => <li key={t.id}>{t.text}</li>)}</ul>
              </div>
            )}
          </div>
        </div>
        <p className="text-xs text-white/35">Weeks run from the 1st, 8th, 15th and 22nd of each month; week 4 runs to the month&apos;s end.</p>
      </Block>

      {/* On track */}
      <Block
        title="Is it on track?"
        plain="The dashed grey line is how many of the 48 tasks the plan expects to be done by each week. The teal line is how many are done. Teal at or above grey means on track."
      >
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={g.burnup} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={(d: string) => short(d)} tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 11 }} interval={1} />
              <YAxis domain={[0, g.progress.total]} tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 11 }} allowDecimals={false} />
              <Tooltip contentStyle={{ background: '#0F1D32', border: '1px solid #1E3A5F', fontSize: 12 }} labelFormatter={(d) => `Week of ${short(String(d))}`} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="stepAfter" dataKey="planned" name="Plan expects" stroke="rgba(255,255,255,0.45)" strokeDasharray="4 4" dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="actual" name="Done" stroke="#2dd4bf" strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {g.progress.byMonth.map((m) => (
            <div key={m.id} className="space-y-1.5 rounded-lg bg-maia-navy-800/60 p-3">
              <div className="flex justify-between text-sm">
                <span>{m.label}{m.draft && <span className="ml-1.5 text-[10px] text-amber-200">draft tasks</span>}</span>
                <span className="font-mono tabular-nums text-white/60">{m.done}/{m.total}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-white/10"><div className="h-full bg-teal-400" style={{ width: `${m.total ? (m.done / m.total) * 100 : 0}%` }} /></div>
            </div>
          ))}
        </div>
        <p className="text-sm text-white/70">
          {g.projection
            ? `Pace so far: about ${g.projection.perWeek} tasks a week. At that pace December's foundation is finished by ${short(g.projection.finishDecember)} and the whole 90 days by ${short(g.projection.finishAll)}.`
            : 'A projection appears once the plan has started and the first task is ticked off.'}{' '}
          <span className="text-white/45">This projects the plan&apos;s own pace only. There are no revenue or audience forecasts until there is a first {term('Baseline')}.</span>
        </p>
      </Block>

      {/* Studios */}
      <Block
        title="Each Studio's next step"
        plain="Where each Studio stands and what has to happen next, in one sentence. Statuses are set in the Command Center further down; marking a Studio active launches nothing by itself."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {g.studios.map((s) => (
            <div key={s.id} className={`space-y-1.5 rounded-xl border p-3.5 ${STATUS_CLS[s.status]}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium">{s.name}</span>
                <span className="text-xs text-white/60">{STATUS_LABEL[s.status]}</span>
              </div>
              <p className="text-sm leading-snug text-white/70">{s.next}</p>
              <p className="font-mono text-[10px] text-white/40">
                {s.wave ? `Wave ${s.wave.n} · ${s.wave.when}` : ''}
                {s.ownerIssue ? <> · <a className="hover:text-white/70" href={ISSUE_URL(s.ownerIssue)} target="_blank" rel="noreferrer">release decided on #{s.ownerIssue} ↗</a></> : ' · no owner record yet: vision stories only'}
              </p>
              {s.id === 'writers' && (
                <div className="space-y-1.5 border-t border-maia-navy-700/70 pt-2">
                  <p className="text-[11px] text-white/55">Live engineering checks from the release record (each one a {term('Readiness gate')}):</p>
                  {gates === 'loading' ? (
                    <p className="text-[11px] text-white/40">Reading the release record…</p>
                  ) : gates ? (
                    <div className="flex flex-wrap gap-1.5">
                      {gates.map((gt) => (
                        <span key={gt.id} title={`${gt.question} (${gt.status === 'grey' ? 'no result yet' : gt.status})`} className="flex items-center gap-1 rounded bg-black/20 px-1.5 py-0.5 text-[10px] text-white/75">
                          <i className={`h-1.5 w-1.5 rounded-full ${GATE_DOT[gt.status] ?? GATE_DOT.grey}`} />{gt.title}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-white/40">The release record could not be read just now.</p>
                  )}
                  <p className="text-[10px] text-white/35">Green passed · amber concern · red failed · grey no result yet</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="rounded-xl bg-maia-navy-800/60 p-3.5 text-sm text-white/65">
          <span className="font-medium text-white/85">How every launch runs (the {term('Launch cycle')}): </span>
          {roadmap.launchCycle.map(([t, name]) => `${t} ${name}`).join(' → ')}.
        </p>
      </Block>

      {/* Glossary */}
      <Block title="Words you'll hear" plain="What the marketing terms in this plan mean. Dotted-underlined words on this page show the same meaning when you hover over them.">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {glossary.map((x) => (
            <div key={x.term}>
              <dt className="text-sm font-medium text-amber-200">{x.term}</dt>
              <dd className="text-sm text-white/60">{x.meaning}</dd>
            </div>
          ))}
        </dl>
      </Block>
    </div>
  );
}
