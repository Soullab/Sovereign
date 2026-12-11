'use client';

/**
 * Corrections for one section of "The full strategy" (#2422).
 *
 * The section reads as before. "Correct this section" opens a calm list of its rows, each
 * with its fields, so a person can correct wording, reorder, add a row, retire one (it stays
 * listed and can be brought back) or put one back as written. Every change is saved with who
 * made it and when, and refused if someone else changed the same row first.
 */

import { useState } from 'react';
import { ArrowDown, ArrowUp, History, Pencil, Plus, RotateCcw } from 'lucide-react';
import { adminFetch } from '@/lib/admin/adminFetch';
import { orderBetween, type EditMap, type EditValue } from '@/lib/marketing/roadmapEditsMerge';
import {
  LONG_MAX,
  SECTION_FIELDS,
  SHORT_MAX,
  strategyKey,
  type EffectiveRow,
  type EffectiveSection,
  type Fields,
  type StrategyOverride,
  type StrategySectionId,
} from '@/lib/marketing/strategyEditsMerge';

const ROLE_LABEL: Record<string, string> = { founder: 'Founder', cto: 'CTO', operations: 'Operations', admin_support: 'Admin support' };
const roleLabel = (r: string | null) => (r ? ROLE_LABEL[r] ?? r : 'Someone');
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function newId(): string {
  const r = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `added-${r.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 36)}`;
}

function describe(before: StrategyOverride | null, after: StrategyOverride | null, labels: Record<string, string>): string {
  if (after === null) return 'put back as written';
  if (after.added && !before?.added) return 'added';
  const parts: string[] = [];
  const bf = before?.fields ?? {};
  for (const [k, v] of Object.entries(after.fields ?? {})) if (bf[k] !== v) parts.push(`${(labels[k] ?? k).toLowerCase()} → “${v.length > 80 ? `${v.slice(0, 80)}…` : v}”`);
  if (after.order !== before?.order) parts.push('reordered');
  if (!!after.retired !== !!before?.retired) parts.push(after.retired ? 'retired' : 'brought back');
  return parts.join(' · ') || 'saved';
}

function RowHistory({ itemKey, labels }: { itemKey: string; labels: Record<string, string> }) {
  const [rows, setRows] = useState<{ at: string; role: string | null; before: StrategyOverride | null; after: StrategyOverride | null }[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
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
    <div>
      <button type="button" onClick={() => void toggle()} aria-expanded={open} className="dtw-soft inline-flex min-h-[36px] items-center gap-1.5 text-[13.5px] underline decoration-1 underline-offset-4">
        <History aria-hidden className="h-3.5 w-3.5" /> {open ? 'Hide history' : 'History'}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 text-[13.5px]">
          {error && <li className="dtw-soft">{error}</li>}
          {!error && rows === null && <li className="dtw-soft">Loading…</li>}
          {rows?.length === 0 && <li className="dtw-soft">No corrections yet: this is the strategy as written.</li>}
          {rows?.map((h, i) => (
            <li key={i} className="dtw-muted"><span className="dtw-soft">{roleLabel(h.role)} · {day(h.at)}:</span> {describe(h.before, h.after, labels)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FieldInputs({ section, idBase, values, onChange }: { section: StrategySectionId; idBase: string; values: Fields; onChange: (f: Fields) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {SECTION_FIELDS[section].map((spec) => {
        const id = `${idBase}-${spec.name}`;
        const set = (v: string) => onChange({ ...values, [spec.name]: v });
        return (
          <div key={spec.name} className={spec.long ? 'sm:col-span-2' : ''}>
            <label htmlFor={id} className="dtw-soft mb-1 block text-[13px]">{spec.label}</label>
            {spec.options ? (
              <select id={id} value={values[spec.name] ?? ''} onChange={(e) => set(e.target.value)} className="dtw-input min-h-[40px] w-full px-3 text-[14.5px]">
                {spec.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : spec.long ? (
              <textarea id={id} value={values[spec.name] ?? ''} maxLength={LONG_MAX} rows={Math.min(10, Math.max(3, Math.ceil((values[spec.name] ?? '').length / 44)))} onChange={(e) => set(e.target.value)} className="dtw-input w-full px-3 py-2 text-[14.5px] leading-snug" />
            ) : (
              <input id={id} value={values[spec.name] ?? ''} maxLength={SHORT_MAX} inputMode={spec.integer ? 'numeric' : undefined} onChange={(e) => set(e.target.value)} className="dtw-input min-h-[40px] w-full px-3 text-[14.5px]" />
            )}
          </div>
        );
      })}
    </div>
  );
}

type Props = {
  section: StrategySectionId;
  data: EffectiveSection;
  edits: EditMap;
  pending: Record<string, boolean>;
  canCorrect: boolean;
  onCorrect: (key: string, value: EditValue | null) => Promise<boolean | 'conflict'>;
};

function RowEditor({ row, index, props }: { row: EffectiveRow; index: number; props: Props }) {
  const { section, data, edits, pending, onCorrect } = props;
  const key = strategyKey(section, row.id);
  const entry = edits[key];
  const current = (entry?.value ?? {}) as StrategyOverride;
  const busy = !!pending[`edit:${key}`];
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Fields>(row.fields);
  const labels = Object.fromEntries(SECTION_FIELDS[section].map((s) => [s.name, s.label]));
  const title = Object.values(row.fields)[0];
  const isStory = section === 'stories';

  const save = async () => {
    // Keep only what differs from the row as written, so "as written" stays exact elsewhere.
    const fields: Fields = {};
    for (const [k, v] of Object.entries(values)) if (row.added || v.trim() !== row.original?.[k]) fields[k] = v.trim();
    const next: StrategyOverride = { ...current, fields };
    if (!row.added && Object.keys(fields).length === 0) delete next.fields;
    if (await onCorrect(key, next)) setOpen(false);
  };
  const move = (dir: -1 | 1) => {
    const list = data.rows;
    const i = index + dir;
    if (i < 0 || i >= list.length) return;
    const a = dir < 0 ? list[i - 1]?.order : list[i].order;
    const b = dir < 0 ? list[i].order : list[i + 1]?.order;
    let order = orderBetween(a, b);
    if (order === row.order) order = list[i].order + (dir < 0 ? -0.001 : 0.001);
    void onCorrect(key, { ...current, order });
  };

  return (
    <li className="dtw-line border-t py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-medium">{title}</div>
          {(row.edited || row.added) && entry && (
            <div className="dtw-soft text-[13px]">{row.added ? 'added' : 'corrected'} · {roleLabel(entry.changedByRole)} · {day(entry.changedAt)}</div>
          )}
        </div>
        {!open && (
          <button type="button" disabled={busy} onClick={() => { setValues(row.fields); setOpen(true); }} aria-label={`Correct: ${title}`} className="dtw-icon-btn flex-none">
            <Pencil aria-hidden className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <FieldInputs section={section} idBase={`${section}-${row.id}`} values={values} onChange={setValues} />
          {isStory && row.fixed && (
            <p className="dtw-soft text-[13px]">
              Claim layer: {String(row.fixed.layer)}. The layer and its gate change only through the claim discipline, with a recorded witness for Live, and are not corrected here. Standing records what the evidence shows; it never makes a story Live.
            </p>
          )}
          {!row.added && row.original && Object.keys(row.original).some((k) => row.original![k] !== row.fields[k]) && (
            <details className="dtw-soft text-[13px]">
              <summary className="cursor-pointer">Show the wording as written</summary>
              <ul className="mt-1 space-y-0.5">
                {Object.entries(row.original).filter(([k, v]) => v !== row.fields[k]).map(([k, v]) => <li key={k}>{labels[k] ?? k}: “{v}”</li>)}
              </ul>
            </details>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void save()} className="dtw-pill dtw-pill-primary" style={{ minHeight: 40, padding: '0 16px' }}>Save</button>
            <button type="button" onClick={() => setOpen(false)} className="dtw-pill" style={{ minHeight: 40, padding: '0 16px' }}>Cancel</button>
            <button type="button" disabled={busy || index === 0} onClick={() => move(-1)} aria-label={`Move up: ${title}`} className="dtw-pill gap-1.5" style={{ minHeight: 40, padding: '0 14px' }}><ArrowUp aria-hidden className="h-3.5 w-3.5" /> Up</button>
            <button type="button" disabled={busy || index === data.rows.length - 1} onClick={() => move(1)} aria-label={`Move down: ${title}`} className="dtw-pill gap-1.5" style={{ minHeight: 40, padding: '0 14px' }}><ArrowDown aria-hidden className="h-3.5 w-3.5" /> Down</button>
            <button type="button" disabled={busy} onClick={() => void onCorrect(key, { ...current, retired: true }).then((ok) => ok && setOpen(false))} className="dtw-pill" style={{ minHeight: 40, padding: '0 16px' }}>Retire</button>
            {!row.added && entry?.value && (
              <button type="button" disabled={busy} onClick={() => void onCorrect(key, null).then((ok) => ok && setOpen(false))} className="dtw-pill gap-1.5" style={{ minHeight: 40, padding: '0 16px' }}>
                <RotateCcw aria-hidden className="h-3.5 w-3.5" /> Put back as written
              </button>
            )}
          </div>
          <RowHistory itemKey={key} labels={labels} />
        </div>
      )}
    </li>
  );
}

export default function StrategyCorrections(props: Props) {
  const { section, data, edits, pending, canCorrect, onCorrect } = props;
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const blank = Object.fromEntries(SECTION_FIELDS[section].map((s) => [s.name, s.options?.[0] ?? '']));
  const [draft, setDraft] = useState<Fields>(blank);

  const keys = [...data.rows, ...data.retired].map((r) => edits[strategyKey(section, r.id)]).filter((e) => e?.value);
  const latest = keys.sort((a, b) => (a!.changedAt < b!.changedAt ? 1 : -1))[0];

  const add = async () => {
    const last = data.rows[data.rows.length - 1];
    const fields = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim()]));
    if (await onCorrect(strategyKey(section, newId()), { added: true, fields, order: orderBetween(last?.order, undefined) })) {
      setDraft(blank);
      setAdding(false);
    }
  };

  if (!canCorrect && !latest) return null;
  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {canCorrect && (
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="dtw-pill gap-1.5" style={{ minHeight: 40, padding: '0 16px' }}>
            <Pencil aria-hidden className="h-3.5 w-3.5" /> {open ? 'Done correcting' : 'Correct this section'}
          </button>
        )}
        {latest && <span className="dtw-soft text-[13.5px]">Last corrected · {roleLabel(latest.changedByRole)} · {day(latest.changedAt)}</span>}
      </div>
      {open && (
        <div className="dtw-surface mt-4 p-5">
          <ul>
            {data.rows.map((r, i) => <RowEditor key={r.id} row={r} index={i} props={props} />)}
          </ul>
          {!adding ? (
            <button type="button" onClick={() => setAdding(true)} className="dtw-soft dtw-line inline-flex min-h-[44px] w-full items-center gap-2 border-t pt-2 text-[14px]">
              <Plus aria-hidden className="h-4 w-4" /> Add a row
            </button>
          ) : (
            <div className="dtw-line space-y-3 border-t pt-3">
              <FieldInputs section={section} idBase={`${section}-new`} values={draft} onChange={setDraft} />
              {section === 'stories' && <p className="dtw-soft text-[13px]">A new story starts as a Vision claim: it is not for public promotion until the claim discipline moves it.</p>}
              <div className="flex gap-2">
                <button type="button" disabled={SECTION_FIELDS[section].some((s) => !draft[s.name]?.trim())} onClick={() => void add()} className="dtw-pill dtw-pill-primary" style={{ minHeight: 40, padding: '0 16px' }}>Add</button>
                <button type="button" onClick={() => { setAdding(false); setDraft(blank); }} className="dtw-pill" style={{ minHeight: 40, padding: '0 16px' }}>Cancel</button>
              </div>
            </div>
          )}
          {data.retired.length > 0 && (
            <details className="mt-3">
              <summary className="dtw-soft min-h-[36px] cursor-pointer text-[13.5px]">Retired ({data.retired.length})</summary>
              <ul className="mt-1">
                {data.retired.map((r) => {
                  const k = strategyKey(section, r.id);
                  const v = (edits[k]?.value ?? {}) as StrategyOverride;
                  return (
                    <li key={r.id} className="dtw-line flex items-start gap-3 border-t py-2.5 text-[14px]">
                      <span className="dtw-soft flex-1 line-through">{Object.values(r.fields)[0]}</span>
                      <button type="button" disabled={!!pending[`edit:${k}`]} onClick={() => { const next = { ...v }; delete next.retired; void onCorrect(k, next); }} className="dtw-accent flex-none text-[13.5px] underline decoration-1 underline-offset-4">
                        Bring back
                      </button>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
