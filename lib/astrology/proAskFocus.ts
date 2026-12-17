/**
 * What the astrologer is pointing at, and what MAIA points back at
 * (founder direction 2026-12-01: "select any supported chart element and ask
 * MAIA about it naturally… MAIA should also be able to direct the member's
 * attention to verified elements on the wheel… Use validated chart
 * identifiers, not unverified model-generated coordinates").
 *
 * Both directions are closed and checked against the calculated chart:
 * - A focus from the page names an aspect, a declination pair or a house. The
 *   server finds it in the chart and writes the phrase MAIA is given; an item
 *   that is not in the chart is refused, never passed on.
 * - MAIA may end an answer with one "SHOW:" line naming items of this chart.
 *   The server keeps only the items it finds in the chart, returns them as
 *   identifiers, and removes the line from the answer, so the marker is never
 *   shown, kept or carried into memory.
 */
import type { BirthChart } from './proEphemerisCalculator';
import { chartBodies, toEclipticLongitude } from './proChartGeometry';
import { ASPECT_DEFINITIONS, MAX_ORB } from './proAspectOrbs';
import type { DeclinationPair } from './proDeclinations';
import { givenAspects } from './proGivenAspects';

export type ProAskFocus =
  | { kind: 'aspect'; a: string; b: string; type?: string }
  | { kind: 'parallel'; a: string; b: string }
  | { kind: 'house'; house: number };

export type ProShowItem =
  | { kind: 'body'; name: string }
  | { kind: 'aspect'; a: string; b: string; type: string }
  | { kind: 'house'; house: number };

const NAME_MAX = 40;
const isName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= NAME_MAX;

/** Shape check only. Returns null for absent, 'invalid' for anything malformed. */
export function parseFocus(value: unknown): ProAskFocus | null | 'invalid' {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return 'invalid';
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v).sort().join(',');
  if (v.kind === 'aspect' && keys === 'a,b,kind,type') {
    if (!isName(v.a) || !isName(v.b) || v.a === v.b || !ASPECT_DEFINITIONS.some((d) => d.type === v.type)) return 'invalid';
    return { kind: 'aspect', a: v.a, b: v.b, type: v.type as string };
  }
  if (v.kind === 'aspect' || v.kind === 'parallel') {
    if (keys !== 'a,b,kind' || !isName(v.a) || !isName(v.b) || v.a === v.b) return 'invalid';
    return { kind: v.kind, a: v.a, b: v.b };
  }
  if (v.kind === 'house') {
    if (keys !== 'house,kind' || !Number.isInteger(v.house) || (v.house as number) < 1 || (v.house as number) > 12) return 'invalid';
    return { kind: 'house', house: v.house as number };
  }
  return 'invalid';
}

const samePair = (x1: string, y1: string, x2: string, y2: string) =>
  (x1 === x2 && y1 === y2) || (x1 === y2 && y1 === x2);

const ANGLES = new Set(['Ascendant', 'Midheaven']);

function longitudeOf(chart: BirthChart, name: string): number | null {
  if (name === 'Ascendant') return toEclipticLongitude(chart.ascendant.sign, chart.ascendant.degree);
  if (name === 'Midheaven') return toEclipticLongitude(chart.midheaven.sign, chart.midheaven.degree);
  return chartBodies(chart).find((b) => b.name === name)?.longitude ?? null;
}

/** The orb of a named aspect between two calculated positions, if within MAX_ORB. */
function orbByGeometry(chart: BirthChart, a: string, b: string, type: string): number | null {
  if (ANGLES.has(a) && ANGLES.has(b)) return null;
  const def = ASPECT_DEFINITIONS.find((d) => d.type === type);
  const la = longitudeOf(chart, a);
  const lb = longitudeOf(chart, b);
  if (!def || la === null || lb === null) return null;
  const raw = Math.abs(la - lb) % 360;
  const orb = Math.abs((raw > 180 ? 360 - raw : raw) - def.angle);
  return orb <= MAX_ORB ? orb : null;
}

/**
 * The phrase MAIA is given for a focus, written from the chart; null when the
 * item is not in this chart.
 */
export function resolveFocus(focus: ProAskFocus, chart: BirthChart, parallels: readonly DeclinationPair[]): string | null {
  if (focus.kind === 'aspect') {
    const aspect = (chart.aspects || []).find((x) => samePair(x.planet1, x.planet2, focus.a, focus.b)
      && (!focus.type || x.type === focus.type));
    if (aspect) return `the ${aspect.planet1} ${aspect.type} ${aspect.planet2} (orb ${aspect.orb.toFixed(1)}°)`;
    // The grid may show an aspect under the member's own wider orbs: check the named
    // type against the two calculated positions, up to the widest orb a setting allows.
    const orb = focus.type ? orbByGeometry(chart, focus.a, focus.b, focus.type) : null;
    return orb !== null ? `the ${focus.a} ${focus.type} ${focus.b} (orb ${orb.toFixed(1)}°, within the astrologer's own orb settings)` : null;
  }
  if (focus.kind === 'parallel') {
    const pair = parallels.find((p) => samePair(p.a, p.b, focus.a, focus.b));
    return pair ? `the ${pair.a} ${pair.type} ${pair.b} in declination (orb ${pair.orb.toFixed(2)}°)` : null;
  }
  const bodies = chartBodies(chart).filter((b) => b.position.house === focus.house).map((b) => b.name);
  return `house ${focus.house} (${bodies.length ? `holding ${bodies.join(', ')}` : 'holding no body'})`;
}

/** The instruction that lets MAIA point at the wheel. */
export const PRO_SHOW_INSTRUCTION =
  '- You can point at the wheel the astrologer is looking at. When it would help them see what you are describing, end your answer with one last line, exactly: "SHOW: " followed by up to six items of this chart separated by semicolons, written as a body ("Moon"), an aspect between two bodies or angles as in the facts ("Moon trine Neptune"), or a house ("house 4"). Name only items that are in the facts. The line is turned into highlights on the wheel and is never shown, so do not mention it or say "SHOW" anywhere else; never say you cannot point at or highlight the chart.';

const SHOW_MAX = 6;
// A SHOW marker at the start of a line (any case, after markdown emphasis) or,
// in capitals, part way along one: everything from the marker on is taken out.
const SHOW_LINE = /^(?:\s*[*_>#-]*\s*)SHOW:\s*(.*)$|^(.*?)[*_]*\bSHOW:\s*(.*)$/i;

/**
 * Take every SHOW line out of an answer and keep only the items that are in
 * this chart. The answer comes back without the lines whether or not any item
 * was valid.
 */
export function extractShow(text: string, chart: BirthChart,
  /** The aspect the astrologer has in hand, already found in this chart: MAIA was given it, so she may show it. */
  inHand: { a: string; b: string; type: string } | null = null,
): { answer: string; show: ProShowItem[] } {
  const lines = text.split('\n');
  const asked: string[] = [];
  const kept: string[] = [];
  for (const line of lines) {
    const m = SHOW_LINE.exec(line);
    // Mid-line markers count only in capitals, so ordinary prose ("let me show: …") stays.
    if (!m || (m[1] === undefined && !/\bSHOW:/.test(line))) { kept.push(line); continue; }
    const items = m[1] ?? m[3] ?? '';
    asked.push(...items.replace(/[*_]+/g, '').split(/[;,]/).map((s) => s.trim()).filter(Boolean));
    const before = (m[2] ?? '').replace(/[*_\s]+$/, '');
    if (before.trim()) kept.push(before);
  }
  const answer = kept.join('\n').trim();
  const bodies = new Set<string>(chartBodies(chart).map((b) => b.name));
  const show: ProShowItem[] = [];
  const seen = new Set<string>();
  const push = (item: ProShowItem) => {
    const key = JSON.stringify(item);
    if (seen.has(key) || show.length >= SHOW_MAX) return;
    seen.add(key);
    show.push(item);
  };
  for (const raw of asked) {
    const item = raw.replace(/[."“”]+$/g, '').replace(/^["“]+/, '').trim();
    const house = /^house\s+(\d{1,2})$/i.exec(item);
    if (house) {
      const n = Number(house[1]);
      if (n >= 1 && n <= 12) push({ kind: 'house', house: n });
      continue;
    }
    const pair = /^(.+?)\s+(conjunction|opposition|trine|square|sextile|quincunx|semisextile|semisquare|sesquiquadrate|quintile|biquintile)\s+(.+)$/i.exec(item);
    if (pair) {
      // Only an aspect MAIA was given can be shown: the same list as her facts.
      const aspect = givenAspects(chart).find((x) =>
        x.type === pair[2].toLowerCase() && samePair(x.planet1, x.planet2, pair[1], pair[3]));
      if (aspect) push({ kind: 'aspect', a: aspect.planet1, b: aspect.planet2, type: aspect.type });
      else if (inHand && inHand.type === pair[2].toLowerCase() && samePair(inHand.a, inHand.b, pair[1], pair[3])) {
        push({ kind: 'aspect', a: inHand.a, b: inHand.b, type: inHand.type });
      }
      continue;
    }
    if (bodies.has(item)) push({ kind: 'body', name: item });
  }
  return { answer, show };
}
