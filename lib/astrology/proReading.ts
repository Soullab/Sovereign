/**
 * READING-DESK-01 — the astrologer's reading: document model.
 *
 * Pure and client- and server-safe: no React, no network, no database. The
 * same validation runs in the browser (to refuse an edit that cannot be kept)
 * and on the server (the only copy that counts).
 *
 * A reading is a list of blocks, in the astrologer's order:
 *   text      the astrologer's own words. Editable.
 *   evidence  a chart fact the astrologer inserted, as a structured reference
 *             plus the label it had when inserted.
 *   maia      a passage the astrologer chose to add from a MAIA answer. It is
 *             never editable and is always marked "from MAIA". It can be
 *             removed. The astrologer writes their own version in a text
 *             block; editing never turns MAIA's text into the astrologer's.
 *
 * Evidence is never silently rewritten. `recheckEvidence` compares each
 * reference with the chart's current calculation and says honestly when a fact
 * is no longer there (an aspect outside the current orb, a changed cusp).
 *
 * Founder rulings 2026-12-06 (#1893): reading persistence is permitted for
 * the astrologer's own reading only; the reading is owner-private and is not
 * sent to MAIA.
 */
import type { Aspect, BirthChart } from './proEphemerisCalculator';
import { ANGLE_DEFINITIONS, BODY_DEFINITIONS, SIGNS, chartBodies, toEclipticLongitude } from './proChartGeometry';
import { ASPECT_DEFINITIONS } from './proAspectOrbs';

export const READING_MAX_BLOCKS = 60;
export const READING_MAX_TEXT = 4000;
export const READING_MAX_TOTAL = 60000;
export const READING_MAX_LABEL = 200;

/** Everything a reference may name: the engine's bodies and the two angles. */
export const READING_POINT_NAMES: readonly string[] = [
  ...BODY_DEFINITIONS.map(([, name]) => name),
  ...ANGLE_DEFINITIONS.map(([, name]) => name),
];
export const READING_ASPECT_NAMES: readonly string[] = ASPECT_DEFINITIONS.map((d) => d.type);

export type EvidenceRef =
  | { type: 'body'; name: string }
  | { type: 'aspect'; a: string; b: string; aspect: string }
  | { type: 'house'; n: number };

export type ReadingBlock =
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'evidence'; ref: EvidenceRef; label: string }
  | { id: string; kind: 'maia'; text: string; at: string };

export interface ReadingDoc { v: 1; blocks: ReadingBlock[] }

export type ReadingDocError =
  | 'invalid_doc' | 'unexpected_field' | 'invalid_block' | 'invalid_ref' | 'invalid_id' | 'duplicate_id'
  | 'too_many_blocks' | 'block_too_long' | 'reading_too_long';

/** The errors that mean "too big", which the route answers as an oversize refusal. */
export function isOversize(error: ReadingDocError): boolean {
  return error === 'too_many_blocks' || error === 'block_too_long' || error === 'reading_too_long';
}

export type ReadingDocValidation = { ok: true; doc: ReadingDoc } | { ok: false; error: ReadingDocError };

export function emptyReadingDoc(): ReadingDoc { return { v: 1, blocks: [] }; }

const ID = /^[A-Za-z0-9_-]{1,24}$/;
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const keysAre = (v: Record<string, unknown>, ...allowed: string[]) =>
  Object.keys(v).length === allowed.length && allowed.every((k) => Object.prototype.hasOwnProperty.call(v, k));
const isPoint = (v: unknown): v is string => typeof v === 'string' && READING_POINT_NAMES.includes(v);
const isIsoInstant = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 40 && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v) && !Number.isNaN(Date.parse(v));

type RefResult = { ok: true; ref: EvidenceRef } | { ok: false; error: ReadingDocError };

function validateRef(input: unknown): RefResult {
  if (!isPlain(input)) return { ok: false, error: 'invalid_ref' };
  if (input.type === 'body') {
    if (!keysAre(input, 'type', 'name') || !isPoint(input.name)) return { ok: false, error: 'invalid_ref' };
    return { ok: true, ref: { type: 'body', name: input.name } };
  }
  if (input.type === 'aspect') {
    if (!keysAre(input, 'type', 'a', 'b', 'aspect') || !isPoint(input.a) || !isPoint(input.b) || input.a === input.b ||
        typeof input.aspect !== 'string' || !READING_ASPECT_NAMES.includes(input.aspect)) return { ok: false, error: 'invalid_ref' };
    return { ok: true, ref: { type: 'aspect', a: input.a, b: input.b, aspect: input.aspect } };
  }
  if (input.type === 'house') {
    if (!keysAre(input, 'type', 'n') || !Number.isInteger(input.n) || (input.n as number) < 1 || (input.n as number) > 12) {
      return { ok: false, error: 'invalid_ref' };
    }
    return { ok: true, ref: { type: 'house', n: input.n as number } };
  }
  return { ok: false, error: 'invalid_ref' };
}

/**
 * Strict: unknown keys are rejected at every level, so nothing rides along in
 * the stored document that this model did not name. The returned document is a
 * rebuilt copy, never the input object.
 */
export function validateReadingDoc(input: unknown): ReadingDocValidation {
  if (!isPlain(input)) return { ok: false, error: 'invalid_doc' };
  if (!keysAre(input, 'v', 'blocks')) return { ok: false, error: 'unexpected_field' };
  if (input.v !== 1 || !Array.isArray(input.blocks)) return { ok: false, error: 'invalid_doc' };
  if (input.blocks.length > READING_MAX_BLOCKS) return { ok: false, error: 'too_many_blocks' };

  const seen = new Set<string>();
  const blocks: ReadingBlock[] = [];
  let total = 0;
  for (const raw of input.blocks) {
    if (!isPlain(raw)) return { ok: false, error: 'invalid_block' };
    if (typeof raw.id !== 'string' || !ID.test(raw.id)) return { ok: false, error: 'invalid_id' };
    if (seen.has(raw.id)) return { ok: false, error: 'duplicate_id' };
    seen.add(raw.id);
    if (raw.kind === 'text') {
      if (!keysAre(raw, 'id', 'kind', 'text')) return { ok: false, error: 'unexpected_field' };
      if (typeof raw.text !== 'string') return { ok: false, error: 'invalid_block' };
      if (raw.text.length > READING_MAX_TEXT) return { ok: false, error: 'block_too_long' };
      total += raw.text.length;
      blocks.push({ id: raw.id, kind: 'text', text: raw.text });
    } else if (raw.kind === 'evidence') {
      if (!keysAre(raw, 'id', 'kind', 'ref', 'label')) return { ok: false, error: 'unexpected_field' };
      const ref = validateRef(raw.ref);
      if (!ref.ok) return ref;
      if (typeof raw.label !== 'string' || raw.label.trim() === '') return { ok: false, error: 'invalid_block' };
      if (raw.label.length > READING_MAX_LABEL) return { ok: false, error: 'block_too_long' };
      total += raw.label.length;
      blocks.push({ id: raw.id, kind: 'evidence', ref: ref.ref, label: raw.label });
    } else if (raw.kind === 'maia') {
      if (!keysAre(raw, 'id', 'kind', 'text', 'at')) return { ok: false, error: 'unexpected_field' };
      if (typeof raw.text !== 'string' || raw.text.trim() === '' || !isIsoInstant(raw.at)) return { ok: false, error: 'invalid_block' };
      if (raw.text.length > READING_MAX_TEXT) return { ok: false, error: 'block_too_long' };
      total += raw.text.length;
      blocks.push({ id: raw.id, kind: 'maia', text: raw.text, at: raw.at });
    } else {
      return { ok: false, error: 'invalid_block' };
    }
    if (total > READING_MAX_TOTAL) return { ok: false, error: 'reading_too_long' };
  }
  return { ok: true, doc: { v: 1, blocks } };
}

// ── Ids, sizes, and MAIA passages ────────────────────────────────────────────

let idSerial = 0;
/** A short id not already used in this document. */
export function newBlockId(doc: ReadingDoc): string {
  const used = new Set(doc.blocks.map((b) => b.id));
  for (;;) {
    idSerial += 1;
    const id = `b${Date.now().toString(36)}${idSerial.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
    if (!used.has(id)) return id;
  }
}

/**
 * MAIA's answer, cut into passages that each fit a block. Cuts fall on
 * paragraph boundaries where they can, and the words are never changed.
 */
export function splitMaiaText(text: string, max = READING_MAX_TEXT): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const out: string[] = [];
  let current = '';
  const push = () => { if (current.trim()) out.push(current.trim()); current = ''; };
  for (const paragraph of clean.split(/\n{2,}/)) {
    if (paragraph.length > max) {
      push();
      for (let i = 0; i < paragraph.length; i += max) out.push(paragraph.slice(i, i + max).trim());
      continue;
    }
    if (current && current.length + 2 + paragraph.length > max) push();
    current = current ? `${current}\n\n${paragraph}` : paragraph;
  }
  push();
  return out.filter(Boolean);
}

/** Add blocks to the end if the whole document would still be valid; otherwise null. */
export function appendBlocks(doc: ReadingDoc, blocks: ReadingBlock[]): ReadingDoc | null {
  const next = { v: 1 as const, blocks: [...doc.blocks, ...blocks] };
  return validateReadingDoc(next).ok ? next : null;
}

// ── Chart facts: what the reading's evidence is checked against ──────────────

export interface ChartFacts {
  points: ReadonlyArray<{ name: string; sign: string; degree: number; house: number | null }>;
  aspects: ReadonlyArray<{ a: string; b: string; type: string; orb: number }>;
  houses: ReadonlyArray<{ n: number; sign: string; degree: number; holds: readonly string[] }>;
}

/**
 * The chart's calculated facts as the cockpit already holds them. `aspects`
 * are the ones the astrologer sees (under their own orb settings); the rest
 * come from the calculation. Nothing is recomputed here.
 */
export function buildChartFacts(chart: BirthChart, aspects: readonly Aspect[] = chart.aspects || []): ChartFacts {
  const points: Array<ChartFacts['points'][number]> = chartBodies(chart).map((b) => ({
    name: b.name, sign: b.position.sign, degree: b.position.degree, house: b.position.house,
  }));
  for (const [key, name] of ANGLE_DEFINITIONS) {
    const angle = chart[key];
    if (angle && toEclipticLongitude(angle.sign, angle.degree) !== null) {
      points.push({ name, sign: angle.sign, degree: angle.degree, house: null });
    }
  }
  const houses: Array<ChartFacts['houses'][number]> = [];
  if (Array.isArray(chart.houses) && chart.houses.length === 12) {
    chart.houses.forEach((cusp, i) => {
      if (!Number.isFinite(cusp) || cusp < 0 || cusp >= 360) return;
      houses.push({
        n: i + 1, sign: SIGNS[Math.floor(cusp / 30)], degree: cusp % 30,
        holds: chartBodies(chart).filter((b) => b.position.house === i + 1).map((b) => b.name),
      });
    });
  }
  return {
    points, houses,
    aspects: aspects
      .filter((x) => Number.isFinite(x.orb))
      .map((x) => ({ a: x.planet1, b: x.planet2, type: x.type, orb: x.orb })),
  };
}

const samePair = (a1: string, b1: string, a2: string, b2: string) =>
  (a1 === a2 && b1 === b2) || (a1 === b2 && b1 === a2);

/**
 * The label for a reference under these facts, or null when the chart's
 * current calculation does not have it. An aspect reads in the reference's own
 * order of the two points.
 */
export function evidenceLabel(ref: EvidenceRef, facts: ChartFacts): string | null {
  if (ref.type === 'body') {
    const p = facts.points.find((x) => x.name === ref.name);
    if (!p) return null;
    return `${p.name} in ${p.sign} ${p.degree.toFixed(2)}°${p.house !== null ? `, house ${p.house}` : ''}`;
  }
  if (ref.type === 'aspect') {
    const x = facts.aspects.find((f) => f.type === ref.aspect && samePair(f.a, f.b, ref.a, ref.b));
    return x ? `${ref.a} ${ref.aspect} ${ref.b}, orb ${x.orb.toFixed(1)}°` : null;
  }
  const h = facts.houses.find((x) => x.n === ref.n);
  if (!h) return null;
  return `House ${h.n}, ${h.sign} ${h.degree.toFixed(2)}° cusp, ${h.holds.length ? `holding ${h.holds.join(', ')}` : 'holding no body'}`;
}

export type EvidenceCheck =
  | { blockId: string; status: 'ok'; label: string; /** True when today's label is not the one stored. */ changed: boolean }
  | { blockId: string; status: 'absent' };

/**
 * Compare each evidence block with the chart as calculated now. The document
 * is not changed: a fact that has moved or gone is reported, never rewritten.
 */
export function recheckEvidence(doc: ReadingDoc, facts: ChartFacts): EvidenceCheck[] {
  const out: EvidenceCheck[] = [];
  for (const block of doc.blocks) {
    if (block.kind !== 'evidence') continue;
    const label = evidenceLabel(block.ref, facts);
    out.push(label === null
      ? { blockId: block.id, status: 'absent' }
      : { blockId: block.id, status: 'ok', label, changed: label !== block.label });
  }
  return out;
}

// ── What the wheel selection offers ──────────────────────────────────────────

/** The astrologer's selection on the wheel, as the dock holds it (structurally the cockpit's InHand). */
export type ReadingSelection =
  | { kind: 'body'; name: string }
  | { kind: 'aspect'; a: string; b: string; type?: string }
  | { kind: 'parallel'; a: string; b: string; type?: string }
  | { kind: 'house'; house: number };

export interface EvidenceOffer { ref: EvidenceRef; label: string }

/**
 * What may be inserted for the selection: a body offers itself and each of its
 * aspects (tightest first); an aspect or a house offers itself. Only facts the
 * chart has are offered. A declination parallel is not a reading reference.
 */
export function evidenceOffers(selection: ReadingSelection | null, facts: ChartFacts): EvidenceOffer[] {
  if (!selection) return [];
  const offers: EvidenceOffer[] = [];
  const add = (ref: EvidenceRef) => {
    const label = evidenceLabel(ref, facts);
    if (label !== null) offers.push({ ref, label });
  };
  if (selection.kind === 'body') {
    add({ type: 'body', name: selection.name });
    [...facts.aspects].filter((x) => x.a === selection.name || x.b === selection.name)
      .sort((x, y) => x.orb - y.orb)
      .forEach((x) => add({ type: 'aspect', a: x.a, b: x.b, aspect: x.type }));
  } else if (selection.kind === 'aspect' && selection.type) {
    add({ type: 'aspect', a: selection.a, b: selection.b, aspect: selection.type });
  } else if (selection.kind === 'house') {
    add({ type: 'house', n: selection.house });
  }
  // Both validators and the stored form need these to be well-formed.
  return offers.filter((o) => validateRef(o.ref).ok);
}
