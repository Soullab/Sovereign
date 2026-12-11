/**
 * Team corrections to the 90-day plan, applied over the plan written in code (#2422).
 *
 * The code-defined plan stays the baseline. Each correction is one override, keyed by what it
 * changes; removing the override ("restore original") brings the baseline back exactly.
 *
 * Keys:
 * - `task:<taskId>`  → { text?, month?, week?, order?, retired?, added? }
 *     A baseline task can be reworded, moved to another week or position, or retired.
 *     A task the team added has `added: true` and an id starting with `added-`.
 * - `week:<month>-<index>` → { title? }   (the week's heading, which carries its dates)
 *
 * Pure and client-safe: no database, no server imports.
 */
import type { PlanMonth, PlanTask } from './strategicRoadmap2027';

export type MonthId = PlanMonth['id'];
export const MONTH_IDS: MonthId[] = ['dec', 'jan', 'feb'];

export type TaskOverride = {
  text?: string;
  month?: MonthId;
  week?: number;
  order?: number;
  retired?: boolean;
  added?: boolean;
};
export type WeekOverride = { title?: string };
/** A strategy row's correction; the shape is checked in strategyEditsMerge.ts. */
export type StrategyRowOverride = { fields?: Record<string, string>; order?: number; retired?: boolean; added?: boolean };
export type EditValue = TaskOverride | WeekOverride | StrategyRowOverride;

export type EditEntry = {
  /** Opaque version token; send it back unchanged with the next write. */
  version: string;
  changedAt: string;
  changedByRole: string | null;
  /** The current override, or null after "restore original". */
  value: EditValue | null;
};

export type EditMap = Record<string, EditEntry>;

export const TEXT_MAX = 400;
export const WEEK_TITLE_MAX = 160;

export type EffectiveTask = PlanTask & {
  /** True when the team changed wording, place or order of a baseline task. */
  edited: boolean;
  added: boolean;
  /** The baseline wording, for "restore original" (null for added tasks). */
  originalText: string | null;
  originalPlace: { month: MonthId; week: number } | null;
  order: number;
};

export type EffectiveWeek = {
  title: string;
  originalTitle: string;
  titleEdited: boolean;
  tasks: EffectiveTask[];
  retired: EffectiveTask[];
};

export type EffectiveMonth = Omit<PlanMonth, 'weeks'> & { weeks: EffectiveWeek[] };

export function taskKey(id: string): string {
  return `task:${id}`;
}
export function weekKey(month: MonthId, index: number): string {
  return `week:${month}-${index}`;
}

const ADDED_ID = /^added-[a-z0-9-]{6,64}$/;
export function isAddedTaskId(id: string): boolean {
  return ADDED_ID.test(id);
}

function clean(s: unknown, max: number): string | null {
  if (typeof s !== 'string') return null;
  const t = s.replace(/\s+/g, ' ').trim();
  return t && t.length <= max ? t : null;
}

/**
 * Checks a proposed override against the baseline plan. Returns the normalized value, or an
 * error message a person can act on. `null` (restore original) is always valid for a known key.
 */
export function validateEdit(
  plan: PlanMonth[],
  key: string,
  value: unknown,
): { ok: true; value: EditValue | null; label: string } | { ok: false; error: string } {
  const week = /^week:(dec|jan|feb)-(\d{1,2})$/.exec(key);
  if (week) {
    const m = plan.find((p) => p.id === week[1]);
    const w = m?.weeks[Number(week[2])];
    if (!m || !w) return { ok: false, error: 'Unknown week.' };
    const label = `Week heading: ${m.label} week ${Number(week[2]) + 1}`;
    if (value === null) return { ok: true, value: null, label };
    const title = clean((value as WeekOverride)?.title, WEEK_TITLE_MAX);
    if (!title) return { ok: false, error: `A week heading needs 1–${WEEK_TITLE_MAX} characters.` };
    return { ok: true, value: { title }, label };
  }

  const task = /^task:(.+)$/.exec(key);
  if (!task) return { ok: false, error: 'Unknown item.' };
  const id = task[1];
  const baseline = findTask(plan, id);
  const added = isAddedTaskId(id);
  if (!baseline && !added) return { ok: false, error: 'Unknown task.' };
  const label = `Plan task: ${baseline?.task.text ?? 'added by the team'}`;
  if (value === null) {
    // An added task has no original to return to: it is retired instead.
    if (added) return { ok: false, error: 'A task the team added is retired rather than restored.' };
    return { ok: true, value: null, label };
  }
  if (typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'The change must be an object.' };

  const v = value as Record<string, unknown>;
  const out: TaskOverride = {};
  if (v.text !== undefined) {
    const text = clean(v.text, TEXT_MAX);
    if (!text) return { ok: false, error: `A task needs 1–${TEXT_MAX} characters.` };
    out.text = text;
  }
  if (v.month !== undefined || v.week !== undefined) {
    const m = plan.find((p) => p.id === v.month);
    if (!m || typeof v.week !== 'number' || !Number.isInteger(v.week) || !m.weeks[v.week]) {
      return { ok: false, error: 'Choose a month and week in the plan.' };
    }
    out.month = m.id;
    out.week = v.week;
  }
  if (v.order !== undefined) {
    if (typeof v.order !== 'number' || !Number.isFinite(v.order)) return { ok: false, error: 'Order must be a number.' };
    out.order = v.order;
  }
  if (v.retired !== undefined) {
    if (typeof v.retired !== 'boolean') return { ok: false, error: 'Retired must be true or false.' };
    if (v.retired) out.retired = true;
  }
  if (added) {
    if (!out.text || out.month === undefined || out.week === undefined) {
      return { ok: false, error: 'A new task needs its wording, month and week.' };
    }
    out.added = true;
  }
  return { ok: true, value: out, label: added ? `Plan task: ${out.text}` : label };
}

function findTask(plan: PlanMonth[], id: string): { task: PlanTask; month: MonthId; week: number; index: number } | null {
  for (const m of plan) {
    for (let wi = 0; wi < m.weeks.length; wi += 1) {
      const ti = m.weeks[wi].tasks.findIndex((t) => t.id === id);
      if (ti >= 0) return { task: m.weeks[wi].tasks[ti], month: m.id, week: wi, index: ti };
    }
  }
  return null;
}

/** The plan as the team has corrected it. Baseline order is 0, 1, 2… within each week. */
export function applyPlanEdits(plan: PlanMonth[], edits: EditMap): EffectiveMonth[] {
  const buckets = new Map<string, { live: EffectiveTask[]; retired: EffectiveTask[] }>();
  const bucket = (m: MonthId, w: number) => {
    const k = `${m}-${w}`;
    if (!buckets.has(k)) buckets.set(k, { live: [], retired: [] });
    return buckets.get(k)!;
  };
  const place = (t: EffectiveTask, o: TaskOverride | null | undefined, month: MonthId, week: number) => {
    const target = o?.month && o.week !== undefined && plan.find((p) => p.id === o.month)?.weeks[o.week]
      ? bucket(o.month, o.week)
      : bucket(month, week);
    (o?.retired ? target.retired : target.live).push(t);
  };

  for (const m of plan) {
    m.weeks.forEach((w, wi) =>
      w.tasks.forEach((t, ti) => {
        const o = edits[taskKey(t.id)]?.value as TaskOverride | null | undefined;
        const moved = o?.month !== undefined && (o.month !== m.id || o.week !== wi);
        const eff: EffectiveTask = {
          id: t.id,
          text: o?.text ?? t.text,
          edited: !!o && (o.text !== undefined && o.text !== t.text || moved || o.order !== undefined),
          added: false,
          originalText: t.text,
          originalPlace: { month: m.id, week: wi },
          order: o?.order ?? ti,
        };
        place(eff, o, m.id, wi);
      }),
    );
  }

  for (const [key, entry] of Object.entries(edits)) {
    const id = key.startsWith('task:') ? key.slice(5) : '';
    const o = entry.value as TaskOverride | null;
    if (!isAddedTaskId(id) || !o?.added || !o.text || !o.month || o.week === undefined) continue;
    const eff: EffectiveTask = {
      id,
      text: o.text,
      edited: false,
      added: true,
      originalText: null,
      originalPlace: null,
      order: o.order ?? Number.MAX_SAFE_INTEGER,
    };
    place(eff, o, o.month, o.week);
  }

  return plan.map((m) => ({
    ...m,
    weeks: m.weeks.map((w, wi) => {
      const b = buckets.get(`${m.id}-${wi}`) ?? { live: [], retired: [] };
      const byOrder = (a: EffectiveTask, c: EffectiveTask) => a.order - c.order || a.id.localeCompare(c.id);
      const titleO = edits[weekKey(m.id, wi)]?.value as WeekOverride | null | undefined;
      return {
        title: titleO?.title ?? w.title,
        originalTitle: w.title,
        titleEdited: !!titleO?.title && titleO.title !== w.title,
        tasks: [...b.live].sort(byOrder),
        retired: [...b.retired].sort(byOrder),
      };
    }),
  }));
}

/** An order value that places a task between two neighbours (either may be missing). */
export function orderBetween(before: number | undefined, after: number | undefined): number {
  if (before === undefined && after === undefined) return 0;
  if (before === undefined) return (after as number) - 1;
  if (after === undefined) return before + 1;
  return (before + after) / 2;
}
