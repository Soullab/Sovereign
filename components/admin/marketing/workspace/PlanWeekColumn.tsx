'use client';

/**
 * One week of the 90-day plan, with the team's corrections (#2422).
 *
 * Anyone in the workspace can tick a task, reword it, move it to another week or position,
 * add one, retire one (it stays listed under "Retired" and can be brought back), and put
 * the written wording back. Every correction is saved with who made it and when, and
 * refused if someone else changed the same item first.
 */

import { useState } from 'react';
import { ArrowDown, ArrowUp, History, Link2, Pencil, Plus, RotateCcw } from 'lucide-react';
import { adminFetch } from '@/lib/admin/adminFetch';
import {
  TEXT_MAX,
  WEEK_TITLE_MAX,
  orderBetween,
  taskKey,
  weekKey,
  type EditMap,
  type EditValue,
  type EffectiveMonth,
  type EffectiveTask,
  type EffectiveWeek,
  type MonthId,
  type TaskOverride,
} from '@/lib/marketing/roadmapEditsMerge';

type DoneEntry = { done: boolean; version: string; changedAt: string; changedByRole: string | null };

const ROLE_LABEL: Record<string, string> = { founder: 'Founder', cto: 'CTO', operations: 'Operations', admin_support: 'Admin support' };
const roleLabel = (r: string | null) => (r ? ROLE_LABEL[r] ?? r : 'Someone');
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export type PlanWeekColumnProps = {
  month: EffectiveMonth;
  weekIndex: number;
  week: EffectiveWeek;
  allMonths: EffectiveMonth[];
  edits: EditMap;
  doneOf: Record<string, DoneEntry>;
  pending: Record<string, boolean>;
  canTick: boolean;
  canCorrect: boolean;
  onTick: (id: string, done: boolean) => void;
  onCorrect: (key: string, value: EditValue | null) => Promise<boolean | 'conflict'>;
  /** Co-Lab decisions linked to tasks. A null title means the reader can't open that decision. */
  decisionOf?: Record<string, { title: string | null }>;
  onOpenDecision?: () => void;
};

function newId(): string {
  const r = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `added-${r.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 36)}`;
}

function describe(before: EditValue | null, after: EditValue | null): string {
  if (after === null) return 'put back as written';
  const a = after as TaskOverride & { title?: string };
  const b = (before ?? {}) as TaskOverride & { title?: string };
  if (a.added && !b.added) return `added “${a.text}”`;
  const parts: string[] = [];
  if (a.title !== undefined && a.title !== b.title) parts.push(`heading → “${a.title}”`);
  if (a.text !== undefined && a.text !== b.text) parts.push(`wording → “${a.text}”`);
  if (a.month !== b.month || a.week !== b.week) if (a.month !== undefined) parts.push('moved');
  if (a.order !== b.order && a.month === b.month && a.week === b.week) parts.push('reordered');
  if (!!a.retired !== !!b.retired) parts.push(a.retired ? 'retired' : 'brought back');
  return parts.join(' · ') || 'saved';
}

function HistoryList({ itemKey }: { itemKey: string }) {
  const [rows, setRows] = useState<{ at: string; role: string | null; before: EditValue | null; after: EditValue | null }[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || rows) return;
    try {
      const res = await adminFetch(`/api/admin/marketing-roadmap?history=${encodeURIComponent(itemKey)}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      setRows(((await res.json()) as { history: typeof rows }).history ?? []);
    } catch {
      setError('The history could not be loaded just now.');
    }
  };
  return (
    <div className="mt-2">
      <button type="button" onClick={() => void toggle()} aria-expanded={open} className="dtw-soft inline-flex min-h-[36px] items-center gap-1.5 text-[13.5px] underline decoration-1 underline-offset-4">
        <History aria-hidden className="h-3.5 w-3.5" /> {open ? 'Hide history' : 'History'}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 text-[13.5px]">
          {error && <li className="dtw-soft">{error}</li>}
          {!error && rows === null && <li className="dtw-soft">Loading…</li>}
          {rows?.length === 0 && <li className="dtw-soft">No corrections yet: this is the plan as written.</li>}
          {rows?.map((h, i) => (
            <li key={i} className="dtw-muted">
              <span className="dtw-soft">{roleLabel(h.role)} · {day(h.at)}:</span> {describe(h.before, h.after)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlaceSelect({ months, value, onChange, id }: { months: EffectiveMonth[]; value: string; onChange: (v: string) => void; id: string }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="dtw-input min-h-[40px] w-full px-3 text-[14.5px]">
      {months.map((m) => (
        <optgroup key={m.id} label={m.label}>
          {m.weeks.map((w, wi) => (
            <option key={wi} value={`${m.id}:${wi}`} title={w.title}>{`${m.label.slice(0, 3)} · week ${wi + 1}`}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function TaskRow(props: PlanWeekColumnProps & { task: EffectiveTask; index: number }) {
  const { task: t, index, week, month, weekIndex, allMonths, edits, doneOf, pending, canTick, canCorrect, onTick, onCorrect, decisionOf, onOpenDecision } = props;
  const decision = decisionOf?.[t.id];
  const key = taskKey(t.id);
  const entry = doneOf[t.id];
  const edit = edits[key];
  const done = !!entry?.done;
  const busy = !!pending[`task:${t.id}`] || !!pending[`edit:${key}`];
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(t.text);
  const [place, setPlace] = useState(`${month.id}:${weekIndex}`);
  const current = (edit?.value ?? {}) as TaskOverride;

  const startEdit = () => {
    setText(t.text);
    setPlace(`${month.id}:${weekIndex}`);
    setEditing(true);
  };

  const saveEdit = async () => {
    const [m, w] = place.split(':');
    const moved = m !== month.id || Number(w) !== weekIndex;
    const next: TaskOverride = { ...current, text: text.trim() };
    if (moved) {
      next.month = m as MonthId;
      next.week = Number(w);
      delete next.order; // goes to the end of its new week
      const target = allMonths.find((x) => x.id === m)?.weeks[Number(w)];
      const last = target?.tasks[target.tasks.length - 1];
      next.order = orderBetween(last?.order, undefined);
    }
    if (await onCorrect(key, next)) setEditing(false);
  };

  const move = (dir: -1 | 1) => {
    const list = week.tasks;
    const i = index + dir;
    if (i < 0 || i >= list.length) return;
    const a = dir < 0 ? list[i - 1]?.order : list[i].order;
    const b = dir < 0 ? list[i].order : list[i + 1]?.order;
    let order = orderBetween(a, b);
    // Two tasks can share an order (added at the same moment): step past the neighbour.
    if (order === t.order) order = list[i].order + (dir < 0 ? -0.001 : 0.001);
    void onCorrect(key, { ...current, month: month.id, week: weekIndex, order });
  };

  return (
    <div className="dtw-line border-t py-3">
      <div className="flex items-start gap-3">
        <input
          id={t.id}
          type="checkbox"
          checked={done}
          disabled={!canTick || busy}
          onChange={(e) => onTick(t.id, e.target.checked)}
          className="mt-1 h-4 w-4 flex-none"
          style={{ accentColor: 'var(--accent)' }}
          aria-label={t.text}
        />
        <div className="min-w-0 flex-1 text-[15px] leading-snug">
          {!editing && (
            <label htmlFor={t.id} className={canTick ? 'cursor-pointer' : 'cursor-default'}>
              <span className={done ? 'dtw-soft line-through' : ''}>{t.text}</span>
            </label>
          )}
          {!editing && decision && (
            decision.title && onOpenDecision ? (
              <button type="button" onClick={onOpenDecision} className="dtw-accent mt-0.5 flex items-start gap-1.5 text-left text-[13px] underline decoration-1 underline-offset-4">
                <Link2 aria-hidden className="mt-0.5 h-3.5 w-3.5 flex-none" /> Decided in Co-Lab: {decision.title}
              </button>
            ) : (
              <span className="dtw-soft mt-0.5 flex items-center gap-1.5 text-[13px]"><Link2 aria-hidden className="h-3.5 w-3.5" /> Linked to a Co-Lab decision</span>
            )
          )}
          {!editing && entry && <span className="dtw-soft block text-[13px]">{done ? 'done' : 'reopened'} · {roleLabel(entry.changedByRole)} · {day(entry.changedAt)}</span>}
          {!editing && (t.edited || t.added) && edit && (
            <span className="dtw-soft block text-[13px]">{t.added ? 'added' : t.originalText !== t.text ? 'reworded' : 'moved'} · {roleLabel(edit.changedByRole)} · {day(edit.changedAt)}</span>
          )}
          {editing && (
            <div className="space-y-2">
              <label className="sr-only" htmlFor={`${t.id}-text`}>Wording</label>
              <textarea
                id={`${t.id}-text`}
                value={text}
                maxLength={TEXT_MAX}
                rows={Math.min(8, Math.max(3, Math.ceil(text.length / 34)))}
                onChange={(e) => setText(e.target.value)}
                className="dtw-input w-full px-3 py-2 text-[15px] leading-snug"
              />
              <label className="dtw-soft block text-[13px]" htmlFor={`${t.id}-place`}>Week</label>
              <PlaceSelect id={`${t.id}-place`} months={allMonths} value={place} onChange={setPlace} />
              {!t.added && t.originalText && t.originalText !== t.text && (
                <p className="dtw-soft text-[13px]">As written: “{t.originalText}”</p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" disabled={busy || !text.trim()} onClick={() => void saveEdit()} className="dtw-pill dtw-pill-primary" style={{ minHeight: 40, padding: '0 16px' }}>Save</button>
                <button type="button" onClick={() => setEditing(false)} className="dtw-pill" style={{ minHeight: 40, padding: '0 16px' }}>Cancel</button>
                <button type="button" disabled={busy || index === 0} onClick={() => move(-1)} aria-label={`Move up: ${t.text}`} className="dtw-pill gap-1.5" style={{ minHeight: 40, padding: '0 14px' }}><ArrowUp aria-hidden className="h-3.5 w-3.5" /> Up</button>
                <button type="button" disabled={busy || index === week.tasks.length - 1} onClick={() => move(1)} aria-label={`Move down: ${t.text}`} className="dtw-pill gap-1.5" style={{ minHeight: 40, padding: '0 14px' }}><ArrowDown aria-hidden className="h-3.5 w-3.5" /> Down</button>
                <button type="button" disabled={busy} onClick={() => void onCorrect(key, { ...current, retired: true }).then((ok) => ok && setEditing(false))} className="dtw-pill" style={{ minHeight: 40, padding: '0 16px' }}>Retire</button>
                {!t.added && edit?.value && (
                  <button type="button" disabled={busy} onClick={() => void onCorrect(key, null).then((ok) => ok && setEditing(false))} className="dtw-pill gap-1.5" style={{ minHeight: 40, padding: '0 16px' }}>
                    <RotateCcw aria-hidden className="h-3.5 w-3.5" /> Put back as written
                  </button>
                )}
              </div>
              <HistoryList itemKey={key} />
            </div>
          )}
        </div>
        {canCorrect && !editing && (
          <button type="button" disabled={busy} onClick={startEdit} aria-label={`Correct: ${t.text}`} className="dtw-icon-btn dtw-reveal -mr-1 -mt-1 flex-none"><Pencil aria-hidden className="h-3.5 w-3.5" /></button>
        )}
      </div>
    </div>
  );
}

export default function PlanWeekColumn(props: PlanWeekColumnProps) {
  const { month, weekIndex, week, allMonths, edits, pending, canCorrect, onCorrect } = props;
  const wKey = weekKey(month.id, weekIndex);
  const wEdit = edits[wKey];
  const [editingTitle, setEditingTitle] = useState(false);
  const [title, setTitle] = useState(week.title);
  const [adding, setAdding] = useState(false);
  const [newText, setNewText] = useState('');
  const busyTitle = !!pending[`edit:${wKey}`];

  const addTask = async () => {
    const last = week.tasks[week.tasks.length - 1];
    const ok = await onCorrect(taskKey(newId()), {
      added: true,
      text: newText.trim(),
      month: month.id,
      week: weekIndex,
      order: orderBetween(last?.order, undefined),
    });
    if (ok) {
      setNewText('');
      setAdding(false);
    }
  };

  return (
    <div>
      <div className="dtw-kicker">Week {weekIndex + 1}</div>
      {!editingTitle ? (
        <div className="mb-2 mt-1 flex items-start gap-2">
          <h4 className="dtw-serif flex-1 text-[18px]">{week.title}</h4>
          {canCorrect && (
            <button type="button" onClick={() => { setTitle(week.title); setEditingTitle(true); }} aria-label={`Correct the heading of week ${weekIndex + 1}`} className="dtw-icon-btn -mt-1">
              <Pencil aria-hidden className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="mb-3 mt-1 space-y-2">
          <label className="dtw-soft block text-[13px]" htmlFor={`${wKey}-title`}>Heading and dates</label>
          <input id={`${wKey}-title`} value={title} maxLength={WEEK_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} className="dtw-input min-h-[40px] w-full px-3 text-[15px]" />
          {week.titleEdited && <p className="dtw-soft text-[13px]">As written: “{week.originalTitle}”</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busyTitle || !title.trim()} onClick={() => void onCorrect(wKey, { title: title.trim() }).then((ok) => ok && setEditingTitle(false))} className="dtw-pill dtw-pill-primary" style={{ minHeight: 40, padding: '0 16px' }}>Save</button>
            <button type="button" onClick={() => setEditingTitle(false)} className="dtw-pill" style={{ minHeight: 40, padding: '0 16px' }}>Cancel</button>
            {wEdit?.value && (
              <button type="button" disabled={busyTitle} onClick={() => void onCorrect(wKey, null).then((ok) => ok && setEditingTitle(false))} className="dtw-pill gap-1.5" style={{ minHeight: 40, padding: '0 16px' }}>
                <RotateCcw aria-hidden className="h-3.5 w-3.5" /> Put back as written
              </button>
            )}
          </div>
          <HistoryList itemKey={wKey} />
        </div>
      )}
      {!editingTitle && week.titleEdited && wEdit && (
        <p className="dtw-soft -mt-1 mb-2 text-[13px]">heading corrected · {roleLabel(wEdit.changedByRole)} · {day(wEdit.changedAt)}</p>
      )}

      {week.tasks.map((t, i) => (
        <TaskRow key={t.id} {...props} task={t} index={i} />
      ))}
      {week.tasks.length === 0 && <p className="dtw-soft dtw-line border-t py-3 text-[14px]">Nothing planned this week.</p>}

      {canCorrect && !adding && (
        <button type="button" onClick={() => setAdding(true)} className="dtw-soft dtw-line mt-0 inline-flex min-h-[44px] w-full items-center gap-2 border-t pt-2 text-[14px]">
          <Plus aria-hidden className="h-4 w-4" /> Add a task
        </button>
      )}
      {adding && (
        <div className="dtw-line space-y-2 border-t pt-3">
          <label className="dtw-soft block text-[13px]" htmlFor={`${wKey}-new`}>New task</label>
          <textarea id={`${wKey}-new`} value={newText} maxLength={TEXT_MAX} rows={2} onChange={(e) => setNewText(e.target.value)} className="dtw-input w-full px-3 py-2 text-[15px]" />
          <div className="flex gap-2">
            <button type="button" disabled={!newText.trim()} onClick={() => void addTask()} className="dtw-pill dtw-pill-primary" style={{ minHeight: 40, padding: '0 16px' }}>Add</button>
            <button type="button" onClick={() => { setAdding(false); setNewText(''); }} className="dtw-pill" style={{ minHeight: 40, padding: '0 16px' }}>Cancel</button>
          </div>
        </div>
      )}

      {week.retired.length > 0 && (
        <details className="mt-3">
          <summary className="dtw-soft min-h-[36px] cursor-pointer text-[13.5px]">Retired ({week.retired.length})</summary>
          <ul className="mt-1">
            {week.retired.map((t) => {
              const k = taskKey(t.id);
              const v = (edits[k]?.value ?? {}) as TaskOverride;
              return (
                <li key={t.id} className="dtw-line flex items-start gap-3 border-t py-2.5 text-[14px]">
                  <span className="dtw-soft flex-1 line-through">{t.text}</span>
                  {canCorrect && (
                    <button type="button" disabled={!!pending[`edit:${k}`]} onClick={() => { const next = { ...v }; delete next.retired; void onCorrect(k, next); }} className="dtw-accent flex-none text-[13.5px] underline decoration-1 underline-offset-4">
                      Bring back
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
