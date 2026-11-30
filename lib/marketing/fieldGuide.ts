/**
 * MKT-CC-03 — plain-language guide derived from the roadmap and the shared MKT-CC-01 state.
 *
 * Pure and client-safe: it imports TYPES only. The roadmap content arrives through the
 * admin-guarded GET /api/admin/marketing-roadmap, so no strategy text is bundled.
 *
 * Reads only. Shared progress is owned by lib/marketing/roadmapState.ts (ops_tasks); this
 * module never writes and keeps no state of its own.
 *
 * Projection discipline: the only projection is the plan's own pace (tasks per week). No
 * revenue, follower or conversion forecasts before a first baseline (roadmap §13).
 *
 * Calendar assumption (shown on the page): week N of a plan month starts on day 1 + 7(N-1)
 * of that month; week 4 runs to the month's end.
 */

import type { PlanningStatus, StrategicRoadmap } from './strategicRoadmap2027';

export type SharedTasks = Record<string, { done: boolean; changedAt: string }>;
export type SharedStudios = Record<string, { status: PlanningStatus; changedAt: string }>;

const DAY = 86_400_000;
const MONTH_START: Record<string, [number, number]> = { dec: [2026, 11], jan: [2027, 0], feb: [2027, 1] };

export const PLAN_START = Date.UTC(2026, 11, 1);
export const PLAN_END = Date.UTC(2027, 2, 1); // exclusive
const YEAR_START = Date.UTC(2026, 11, 1);
const YEAR_END = Date.UTC(2027, 11, 1);

export type GuideTask = {
  id: string;
  text: string;
  monthLabel: string;
  week: number;
  weekTitle: string;
  draft: boolean;
  start: number;
  end: number;
  done: boolean;
};

export function scheduleTasks(roadmap: StrategicRoadmap, tasks: SharedTasks): GuideTask[] {
  const out: GuideTask[] = [];
  roadmap.plan.forEach((m) => {
    const [y, mo] = MONTH_START[m.id];
    const monthStart = Date.UTC(y, mo, 1);
    const monthEnd = Date.UTC(y, mo + 1, 1);
    m.weeks.forEach((w, wi) => {
      const start = monthStart + 7 * wi * DAY;
      const end = wi === m.weeks.length - 1 ? monthEnd : start + 7 * DAY;
      w.tasks.forEach((t) =>
        out.push({ id: t.id, text: t.text, monthLabel: m.label, week: wi + 1, weekTitle: w.title, draft: m.draft, start, end, done: !!tasks[t.id]?.done }),
      );
    });
  });
  return out;
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const longDate = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function deriveGuide(roadmap: StrategicRoadmap, tasks: SharedTasks, studios: SharedStudios, nowMs: number) {
  const all = scheduleTasks(roadmap, tasks);
  const total = all.length;
  const doneCount = all.filter((t) => t.done).length;
  const position: 'before' | 'during' | 'after' = nowMs < PLAN_START ? 'before' : nowMs >= PLAN_END ? 'after' : 'during';
  const current = all.find((t) => nowMs >= t.start && nowMs < t.end) ?? null;
  const weekStart = current ? current.start : position === 'before' ? PLAN_START : null;
  const thisWeek = weekStart === null ? [] : all.filter((t) => t.start === weekStart);
  const nextStart = thisWeek[0]?.end ?? null;
  const nextWeek = nextStart === null ? [] : all.filter((t) => t.start === nextStart);
  const overdue = all.filter((t) => t.end <= nowMs && !t.done);
  const daysToStart = Math.ceil((PLAN_START - nowMs) / DAY);

  const byMonth = roadmap.plan.map((m) => {
    const ts = all.filter((t) => t.monthLabel === m.label);
    return { id: m.id, label: m.label, draft: m.draft, done: ts.filter((t) => t.done).length, total: ts.length };
  });

  // Burn-up. A task currently marked done became done at its last change (changedAt), so the
  // cumulative count by date is the done tasks changed on or before that date.
  const doneTimes = all.filter((t) => t.done).map((t) => Date.parse(tasks[t.id]?.changedAt ?? '') || nowMs);
  const points: number[] = [];
  for (let d = PLAN_START; d < PLAN_END; d += 7 * DAY) points.push(d);
  points.push(PLAN_END);
  const burnup = points.map((d) => ({
    date: day(d),
    planned: all.filter((t) => t.end <= d + DAY).length,
    actual: d <= Math.max(nowMs, PLAN_START) ? doneTimes.filter((x) => x < d + DAY).length : null,
  }));

  let projection: { perWeek: number; finishAll: string; finishDecember: string; onTrack: boolean } | null = null;
  if (position !== 'before' && doneCount > 0) {
    const pace = doneCount / Math.max(1, (nowMs - PLAN_START) / DAY);
    const finish = (remaining: number) => nowMs + (Math.max(0, remaining) / pace) * DAY;
    const finishAllMs = finish(total - doneCount);
    projection = {
      perWeek: Math.round(pace * 70) / 10,
      finishAll: day(finishAllMs),
      finishDecember: day(finish(byMonth[0].total - byMonth[0].done)),
      onTrack: finishAllMs <= PLAN_END,
    };
  }

  const studioRows = roadmap.studios.map((s) => {
    const status: PlanningStatus = studios[s.id]?.status ?? 'unassessed';
    const waveN = roadmap.guide.studioWave[s.id];
    const wave = roadmap.waves.find((w) => w.n === waveN) ?? null;
    return { id: s.id, name: s.name, ownerIssue: s.ownerIssue, status, next: roadmap.guide.studioNext[status], wave: wave ? { n: wave.n, when: wave.when } : null };
  });
  const active = studioRows.filter((s) => s.status === 'active').length;
  const unassessed = studioRows.filter((s) => s.status === 'unassessed').length;
  const openQuestions = roadmap.guide.openQuestions.length;

  const summary: string[] = [];
  if (position === 'before') {
    summary.push(`The 90-day plan starts on 1 December, in ${daysToStart} ${plural(daysToStart, 'day', 'days')}. Week 1 is about ${roadmap.plan[0].weeks[0].title.toLowerCase()}.`);
  } else if (position === 'during' && current) {
    summary.push(`We are in ${current.monthLabel} week ${current.week}: ${current.weekTitle.toLowerCase()}. ${doneCount} of ${total} plan tasks are done.`);
  } else {
    summary.push(`The 90-day plan has ended. ${doneCount} of ${total} tasks were done.`);
  }
  if (position !== 'before') {
    summary.push(overdue.length ? `${overdue.length} ${plural(overdue.length, 'task is past its', 'tasks are past their')} week and not done yet.` : 'Nothing is overdue.');
    summary.push(
      projection
        ? projection.onTrack
          ? `At the current pace the whole plan finishes by ${longDate(Date.parse(projection.finishAll))}, before the end of February.`
          : `At the current pace the whole plan finishes around ${longDate(Date.parse(projection.finishAll))}, later than the end of February.`
        : 'There is no pace yet, because nothing has been ticked off.',
    );
  }
  summary.push(`${openQuestions} ${plural(openQuestions, 'decision is', 'decisions are')} still open on the owner record.`);
  summary.push(`${active} ${plural(active, 'Studio is', 'Studios are')} marked active and ${unassessed} ${plural(unassessed, 'has', 'have')} not been assessed yet.`);

  return {
    summary,
    position,
    current: current ? { month: current.monthLabel, week: current.week, title: current.weekTitle } : null,
    thisWeek,
    nextWeek,
    overdue,
    progress: { done: doneCount, total, byMonth },
    burnup,
    projection,
    studios: studioRows,
    yearFraction: Math.min(1, Math.max(0, (nowMs - YEAR_START) / (YEAR_END - YEAR_START))),
  };
}

export type Guide = ReturnType<typeof deriveGuide>;
