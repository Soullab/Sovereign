/**
 * Team corrections to "The full strategy" (#2422; founder "Yes, strategy next", 2026-12-11).
 *
 * Seven sections can be corrected: workstreams, December deliverables, launch waves, story
 * candidates, partnerships, dependencies and evaluation. The strategy written in code stays
 * the baseline; each correction is one override keyed `strategy:<section>:<rowId>`, and
 * removing it ("put back as written") brings the baseline row back exactly.
 *
 * Row ids come from each row's own name (not its position), so a later change to the code
 * that inserts a row cannot attach a correction to the wrong row.
 *
 * Claim discipline (docs/canon/MARKETING_CLAIM_DISCIPLINE.md): a story's claim layer, its gate
 * and its witness are not editable here. A story becomes Live only through a recorded witness,
 * never through a wording correction; a story the team adds is always Vision.
 *
 * Pure and client-safe: no database, no server imports.
 */
import type { EditMap } from './roadmapEditsMerge';

export const STRATEGY_SECTIONS = ['workstreams', 'deliverables', 'waves', 'stories', 'partnerships', 'dependencies', 'evaluation'] as const;
export type StrategySectionId = (typeof STRATEGY_SECTIONS)[number];

type FieldSpec = { name: string; label: string; long?: boolean; options?: string[]; integer?: boolean };

/** The fields a person can correct, per section, in the order the form shows them. */
export const SECTION_FIELDS: Record<StrategySectionId, FieldSpec[]> = {
  workstreams: [
    { name: 'name', label: 'Workstream' },
    { name: 'scope', label: 'Scope', long: true },
    { name: 'owners', label: 'Who carries it' },
  ],
  deliverables: [
    { name: 'name', label: 'Deliverable' },
    { name: 'purpose', label: 'Purpose', long: true },
    { name: 'owner', label: 'Proposed owner' },
  ],
  waves: [
    { name: 'when', label: 'When' },
    { name: 'studios', label: 'Studios (separate with commas)' },
    { name: 'aim', label: 'Aim', long: true },
  ],
  stories: [
    { name: 'name', label: 'Story' },
    { name: 'wave', label: 'Wave', integer: true },
    { name: 'studio', label: 'Studio' },
    { name: 'story', label: 'The story', long: true },
    { name: 'centerOfGravity', label: 'Center of gravity', long: true },
    { name: 'standing', label: 'Standing', long: true },
    { name: 'source', label: 'Source' },
  ],
  partnerships: [
    { name: 'community', label: 'Community' },
    { name: 'opportunity', label: 'Potential opportunity', long: true },
  ],
  dependencies: [
    { name: 'capability', label: 'Capability' },
    { name: 'priority', label: 'Priority', options: ['P0', 'P1', 'P2'] },
    { name: 'benefit', label: 'Marketing benefit', long: true },
  ],
  evaluation: [
    { name: 'dimension', label: 'Dimension' },
    { name: 'indicator', label: 'Success indicator', long: true },
  ],
};

export const SHORT_MAX = 160;
export const LONG_MAX = 1200;

export type Fields = Record<string, string>;
export type StrategyOverride = { fields?: Fields; order?: number; retired?: boolean; added?: boolean };

/** A strategy row as written in code, reduced to its editable fields plus what stays fixed. */
export type BaseRow = { id: string; fields: Fields; fixed?: Record<string, unknown> };

export type EffectiveRow = BaseRow & {
  edited: boolean;
  added: boolean;
  /** The row as written, for "put back as written" (null for added rows). */
  original: Fields | null;
  order: number;
};

export type EffectiveSection = { rows: EffectiveRow[]; retired: EffectiveRow[] };

export function rowSlug(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function strategyKey(section: StrategySectionId, rowId: string): string {
  return `strategy:${section}:${rowId}`;
}

const ADDED_ID = /^added-[a-z0-9-]{6,64}$/;

type RoadmapLike = {
  workstreams: { n: string; name: string; scope: string; owners: string }[];
  decemberDeliverables: readonly (readonly string[])[] | string[][];
  waves: { n: number; when: string; studios: string[]; aim: string }[];
  stories: {
    name: string;
    wave: number;
    studio: string;
    layer: string;
    story: string;
    centerOfGravity: string;
    standing: string;
    gate: string;
    source: string;
    witness: string | null;
  }[];
  partnerships: readonly (readonly string[])[] | string[][];
  dependencies: readonly (readonly string[])[] | string[][];
  evaluation: readonly (readonly string[])[] | string[][];
};

/** Each section's rows as written in code, in the shape the editor and the merge share. */
export function baseRows(rm: RoadmapLike): Record<StrategySectionId, BaseRow[]> {
  const pair = (rows: readonly (readonly string[])[], names: string[]): BaseRow[] =>
    rows.map((r) => ({ id: rowSlug(r[0]), fields: Object.fromEntries(names.map((n, i) => [n, String(r[i] ?? '')])) }));
  return {
    workstreams: rm.workstreams.map((w) => ({ id: rowSlug(w.name), fields: { name: w.name, scope: w.scope, owners: w.owners } })),
    deliverables: pair(rm.decemberDeliverables, ['name', 'purpose', 'owner']),
    waves: rm.waves.map((w) => ({ id: `wave-${w.n}`, fields: { when: w.when, studios: w.studios.join(', '), aim: w.aim }, fixed: { n: w.n } })),
    stories: rm.stories.map((s) => ({
      id: rowSlug(s.name),
      fields: { name: s.name, wave: String(s.wave), studio: s.studio, story: s.story, centerOfGravity: s.centerOfGravity, standing: s.standing, source: s.source },
      fixed: { layer: s.layer, gate: s.gate, witness: s.witness },
    })),
    partnerships: pair(rm.partnerships, ['community', 'opportunity']),
    dependencies: pair(rm.dependencies, ['capability', 'priority', 'benefit']),
    evaluation: pair(rm.evaluation, ['dimension', 'indicator']),
  };
}

function clean(s: unknown, max: number): string | null {
  if (typeof s !== 'string') return null;
  const t = s.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim();
  return t && t.length <= max ? t : null;
}

/** Checks a proposed correction against the strategy as written. */
export function validateStrategyEdit(
  rm: RoadmapLike,
  key: string,
  value: unknown,
): { ok: true; value: StrategyOverride | null; label: string } | { ok: false; error: string } {
  const m = /^strategy:([a-z]+):([a-z0-9-]{1,72})$/.exec(key);
  if (!m || !(STRATEGY_SECTIONS as readonly string[]).includes(m[1])) return { ok: false, error: 'Unknown strategy item.' };
  const section = m[1] as StrategySectionId;
  const rowId = m[2];
  const base = baseRows(rm)[section].find((r) => r.id === rowId);
  const added = ADDED_ID.test(rowId);
  if (!base && !added) return { ok: false, error: 'Unknown strategy item.' };
  const labelOf = (f: Fields | undefined) => `Strategy · ${section}: ${Object.values(f ?? {})[0] ?? rowId}`;

  if (value === null) {
    if (added) return { ok: false, error: 'A row the team added is retired rather than put back.' };
    return { ok: true, value: null, label: labelOf(base?.fields) };
  }
  if (typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'The change must be an object.' };
  const v = value as Record<string, unknown>;
  const out: StrategyOverride = {};

  if (v.fields !== undefined) {
    if (typeof v.fields !== 'object' || v.fields === null || Array.isArray(v.fields)) return { ok: false, error: 'Fields must be an object.' };
    const specs = SECTION_FIELDS[section];
    const fields: Fields = {};
    for (const [name, raw] of Object.entries(v.fields as Record<string, unknown>)) {
      const spec = specs.find((s) => s.name === name);
      if (!spec) return { ok: false, error: `“${name}” can’t be corrected here.` };
      const max = spec.long ? LONG_MAX : SHORT_MAX;
      const text = clean(raw, max);
      if (!text) return { ok: false, error: `${spec.label} needs 1–${max} characters.` };
      if (spec.options && !spec.options.includes(text)) return { ok: false, error: `${spec.label} must be one of ${spec.options.join(', ')}.` };
      if (spec.integer && !/^[1-9]$/.test(text)) return { ok: false, error: `${spec.label} must be a number from 1 to 9.` };
      fields[name] = text;
    }
    out.fields = fields;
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
    const missing = SECTION_FIELDS[section].find((s) => !out.fields?.[s.name]);
    if (missing) return { ok: false, error: `A new row needs ${missing.label.toLowerCase()}.` };
    out.added = true;
  }
  return { ok: true, value: out, label: labelOf(out.fields ?? base?.fields) };
}

/** Each section as the team has corrected it. Baseline order is 0, 1, 2… */
export function applyStrategyEdits(rm: RoadmapLike, edits: EditMap): Record<StrategySectionId, EffectiveSection> {
  const base = baseRows(rm);
  const out = {} as Record<StrategySectionId, EffectiveSection>;
  for (const section of STRATEGY_SECTIONS) {
    const live: EffectiveRow[] = [];
    const retired: EffectiveRow[] = [];
    base[section].forEach((r, i) => {
      const o = edits[strategyKey(section, r.id)]?.value as StrategyOverride | null | undefined;
      const fields = { ...r.fields, ...(o?.fields ?? {}) };
      const changed = Object.keys(fields).some((k) => fields[k] !== r.fields[k]);
      const row: EffectiveRow = { ...r, fields, edited: changed || o?.order !== undefined, added: false, original: r.fields, order: o?.order ?? i };
      (o?.retired ? retired : live).push(row);
    });
    const prefix = `strategy:${section}:`;
    for (const [key, entry] of Object.entries(edits)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      const o = entry.value as StrategyOverride | null;
      if (!ADDED_ID.test(id) || !o?.added || !o.fields) continue;
      const row: EffectiveRow = {
        id,
        fields: { ...o.fields },
        // A story the team adds is a Vision claim until a witness moves it, outside this editor.
        fixed: section === 'stories' ? { layer: 'Vision', gate: 'Becomes Designed or Live only through the claim discipline, with a recorded witness for Live.', witness: null } : undefined,
        edited: false,
        added: true,
        original: null,
        order: o.order ?? Number.MAX_SAFE_INTEGER,
      };
      (o.retired ? retired : live).push(row);
    }
    const byOrder = (a: EffectiveRow, b: EffectiveRow) => a.order - b.order || a.id.localeCompare(b.id);
    if (section === 'waves') {
      // A wave keeps its number when others are moved or retired, so stories that name a wave
      // still point at it. A wave the team adds takes the next free number.
      let next = Math.max(0, ...base.waves.map((w) => Number(w.fixed?.n ?? 0)));
      for (const r of [...live, ...retired].filter((x) => x.added).sort((a, b) => a.id.localeCompare(b.id))) r.fixed = { n: ++next };
    }
    out[section] = { rows: live.sort(byOrder), retired: retired.sort(byOrder) };
  }
  return out;
}
