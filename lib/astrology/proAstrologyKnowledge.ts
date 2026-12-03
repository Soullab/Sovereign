/**
 * What MAIA knows in Astrology Studio beyond one chart's planets
 * (founder, 2026-12-01: "she should know fundamental astrology" and "should be
 * conversant and highly educated in my work").
 *
 * Two kinds of material, kept apart:
 * - Chart facts, calculated here from the chart: house cusps with their
 *   rulers, signs holding no cusp, and where the chart sits on the Spiralogic
 *   house wheel. Data, not a reading.
 * - The Spiralogic reference: Kelly Nezat's method, from the authorized
 *   Elemental Alchemy corpus (docs/corpus-authority/elemental-alchemy.md,
 *   SHA-256 f57f17e6…). The book defines the elements, their three phases and
 *   the triad they share with astrology's modalities; it does not assign
 *   houses. The house wheel (spiralogicHouseMapping.ts) is Kelly's application
 *   of the method to the houses (founder ruling 2026-12-01: "Mine, teach it"),
 *   and is taught as that, never as the book.
 */
import type { BirthChart, HouseSystem } from './proEphemerisCalculator';
import { chartBodies } from './proChartGeometry';
import { ELEMENT_ORDER, elementalOverview, type Element } from './proElementalOverview';
import { SPIRALOGIC_HOUSE_MAPPING } from './spiralogicHouseMapping';

const SIGNS = [
  'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
  'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
] as const;

/** Traditional (classical) rulers. */
export const TRADITIONAL_RULER: Record<string, string> = {
  Aries: 'Mars', Taurus: 'Venus', Gemini: 'Mercury', Cancer: 'Moon', Leo: 'Sun', Virgo: 'Mercury',
  Libra: 'Venus', Scorpio: 'Mars', Sagittarius: 'Jupiter', Capricorn: 'Saturn', Aquarius: 'Saturn', Pisces: 'Jupiter',
};
/** Modern rulers, where they differ from the traditional ones. */
export const MODERN_RULER: Record<string, string> = { Scorpio: 'Pluto', Aquarius: 'Uranus', Pisces: 'Neptune' };

/** Traditional essential dignity of the seven classical planets by sign. */
const DOMICILE: Record<string, string[]> = {
  Sun: ['Leo'], Moon: ['Cancer'], Mercury: ['Gemini', 'Virgo'], Venus: ['Taurus', 'Libra'],
  Mars: ['Aries', 'Scorpio'], Jupiter: ['Sagittarius', 'Pisces'], Saturn: ['Capricorn', 'Aquarius'],
};
const EXALTATION: Record<string, string> = {
  Sun: 'Aries', Moon: 'Taurus', Mercury: 'Virgo', Venus: 'Pisces', Mars: 'Capricorn', Jupiter: 'Cancer', Saturn: 'Libra',
};
const opposite = (sign: string) => SIGNS[(SIGNS.indexOf(sign as typeof SIGNS[number]) + 6) % 12];

/** The classical planets' essential dignity in this chart; peregrine planets are listed as such. */
export function dignityFacts(chart: BirthChart): string {
  const parts = chartBodies(chart).filter((b) => DOMICILE[b.name]).map((b) => {
    const sign = b.position.sign;
    const states: string[] = [];
    if (DOMICILE[b.name].includes(sign)) states.push('domicile');
    if (EXALTATION[b.name] === sign) states.push('exaltation');
    if (DOMICILE[b.name].some((s) => opposite(s) === sign)) states.push('detriment');
    if (opposite(EXALTATION[b.name]) === sign) states.push('fall');
    return `${b.name} in ${sign}, ${states.length ? states.join(' and ') : 'peregrine (no essential dignity by sign)'}`;
  });
  return parts.length ? `  Essential dignity (traditional, by sign): ${parts.join('; ')}` : '';
}

const HOUSE_SYSTEM_LABEL: Record<HouseSystem, string> = {
  'whole-sign': 'Whole Sign', equal: 'Equal', porphyry: 'Porphyry', placidus: 'Placidus', koch: 'Koch',
};
export function houseSystemLabel(system: unknown): string | null {
  return typeof system === 'string' && Object.prototype.hasOwnProperty.call(HOUSE_SYSTEM_LABEL, system)
    ? HOUSE_SYSTEM_LABEL[system as HouseSystem] : null;
}

function deg(value: number): string {
  const d = Math.floor(value);
  return `${d}°${String(Math.min(59, Math.round((value - d) * 60))).padStart(2, '0')}′`;
}

function zodiac(longitude: number): { sign: string; degree: number } {
  const lon = ((longitude % 360) + 360) % 360;
  return { sign: SIGNS[Math.floor(lon / 30)], degree: lon % 30 };
}

/**
 * The chart ruler: the ruler of the rising sign, and where it is (M3, founder
 * go-ahead 2026-12-03, #1893). Traditional first; the modern ruler too where one
 * differs. Empty when the chart has no rising sign.
 */
export function chartRulerFact(chart: BirthChart): string {
  const rising = chart.ascendant?.sign;
  const traditional = rising ? TRADITIONAL_RULER[rising] : undefined;
  if (!traditional) return '';
  const bodies = new Map(chartBodies(chart).map((b) => [b.name as string, b]));
  const where = (name: string) => {
    const b = bodies.get(name);
    return b ? `${name}, in ${b.position.sign} ${deg(b.position.degree)}, house ${b.position.house}${b.position.retrograde ? ', retrograde' : ''}` : name;
  };
  const modern = MODERN_RULER[rising];
  return `  Chart ruler (ruler of the ${rising} Ascendant): ${where(traditional)}${modern ? `; in modern usage also ${where(modern)}` : ''}`;
}

/**
 * The conventions behind these facts, stated so MAIA never has to assume them
 * (M3): the zodiac, the frame, and the orbs the aspects were found with.
 */
export function chartConventionsFact(aspects: ReadonlyArray<{ type: string; orb: number }>, closeOrb: number): string {
  const byOrb = new Map<number, string[]>();
  for (const a of aspects) byOrb.set(a.orb, [...(byOrb.get(a.orb) ?? []), a.type]);
  const orbs = [...byOrb.entries()].sort((x, y) => y[0] - x[0]).map(([orb, types]) => `${types.join(', ')} ${orb}°`).join('; ');
  return `  Conventions: tropical zodiac, geocentric positions. Aspects are found with these orbs: ${orbs}. The aspects listed below are the major ones within ${closeOrb}°, plus any aspect that forms a named pattern. The astrologer's own orb settings on the page are not applied to these facts.`;
}

/**
 * The twelve house cusps with each cusp sign's ruler and where that ruler is,
 * and any sign that holds no cusp (intercepted). Empty if the chart carries no
 * twelve cusps.
 */
export function houseCuspFacts(chart: BirthChart, systemLabel: string | null): string {
  const cusps = Array.isArray(chart.houses) ? chart.houses : [];
  if (cusps.length !== 12 || cusps.some((c) => typeof c !== 'number' || !Number.isFinite(c))) return '';
  const bodies = new Map(chartBodies(chart).map((b) => [b.name as string, b]));
  const where = (name: string) => {
    const b = bodies.get(name);
    return b ? `${name} in ${b.position.sign}, house ${b.position.house}` : name;
  };
  const lines = cusps.map((lon, i) => {
    const { sign, degree } = zodiac(lon);
    const traditional = TRADITIONAL_RULER[sign];
    const modern = MODERN_RULER[sign];
    const rulers = modern
      ? `ruler ${where(traditional)} (traditional), ${where(modern)} (modern)`
      : `ruler ${where(traditional)}`;
    return `    ${i + 1}: ${sign} ${deg(degree)}, ${rulers}`;
  });
  const cuspSigns = cusps.map((lon) => zodiac(lon).sign);
  // The house a sign lies wholly inside: the one whose span holds the sign's start.
  const houseHolding = (lon: number) => {
    for (let i = 0; i < 12; i += 1) {
      const span = (((cusps[(i + 1) % 12] - cusps[i]) % 360) + 360) % 360;
      if ((((lon - cusps[i]) % 360) + 360) % 360 < span) return i + 1;
    }
    return null;
  };
  const intercepted = SIGNS.flatMap((s, i) => {
    if (cuspSigns.includes(s)) return [];
    const house = houseHolding(i * 30 + 0.5);
    return [house ? `${s} (within house ${house})` : s];
  });
  const doubled = SIGNS.filter((s) => cuspSigns.filter((c) => c === s).length > 1).map((s) => {
    const houses = cuspSigns.flatMap((c, i) => (c === s ? [i + 1] : []));
    return `${s} (houses ${houses.join(' and ')})`;
  });
  return [
    `  House cusps${systemLabel ? ` (${systemLabel} houses)` : ''}:`,
    ...lines,
    `  Signs holding no cusp (intercepted): ${intercepted.length ? intercepted.join(', ') : 'none'}`,
    `  Signs on two cusps: ${doubled.length ? doubled.join(', ') : 'none'}`,
    '  The house given for each body counts a body within 5° before the 1st, 4th, 7th or 10th cusp as in that angular house; that is this workstation\'s rule, not an error.',
  ].join('\n');
}

const ELEMENT_WORD: Record<Element, string> = { fire: 'Fire', water: 'Water', earth: 'Earth', air: 'Air' };

/**
 * The book's phase names (Elemental Alchemy, chapters 5–8), keyed by the house
 * wheel's vector / circle / spiral, which the book equates with the initiating,
 * immersion and integrative phases.
 */
const BOOK_PHASE: Record<Element, Record<'vector' | 'circle' | 'spiral', string>> = {
  fire: { vector: 'initiating: Purpose', circle: 'immersion: Play', spiral: 'integrative: Practice' },
  water: { vector: 'initiating: Heart', circle: 'immersion: Healing', spiral: 'integrative: Holy' },
  earth: { vector: 'initiating: Mission', circle: 'immersion: Method', spiral: 'integrative: Medicine' },
  air: { vector: 'initiating: Connection', circle: 'immersion: Community', spiral: 'integrative: Consciousness' },
};

/**
 * Where one chart sits in the Spiralogic view: element and modality counts by
 * sign, and the bodies in each house of the Spiralogic house wheel. Counts and
 * placements only.
 */
export function spiralogicChartFacts(chart: BirthChart): string {
  const o = elementalOverview(chart);
  const count = (names: string[]) => `${names.length}${names.length ? ` (${names.join(', ')})` : ''}`;
  const lines = [
    '  Spiralogic view of this chart (elements and modalities count the ten planets and the Ascendant by sign; the house wheel lists every body placed):',
    `    Elements: ${ELEMENT_ORDER.map((e) => `${ELEMENT_WORD[e]} ${count(o.elements[e])}`).join('; ')}`,
    `    Modalities: cardinal ${count(o.modalities.cardinal)}; fixed ${count(o.modalities.fixed)}; mutable ${count(o.modalities.mutable)}`,
    '    House wheel, each element\'s three houses in order (bodies placed in them):',
  ];
  for (const e of ELEMENT_ORDER) {
    const stations = o.pathways[e].map((s) =>
      `house ${s.house} ${s.phase} (${BOOK_PHASE[e][s.phase]}) ${s.bodies.length ? s.bodies.map((b) => b.name).join(', ') : 'empty'}`);
    lines.push(`      ${ELEMENT_WORD[e]}: ${stations.join(' → ')}`);
  }
  return lines.join('\n');
}

/** The house wheel, written from the mapping itself so the two cannot drift. */
function houseWheelLines(): string {
  return ELEMENT_ORDER.map((e) => {
    const stations = Object.entries(SPIRALOGIC_HOUSE_MAPPING)
      .filter(([, d]) => d.element === e)
      .sort(([, a], [, b]) => ['vector', 'circle', 'spiral'].indexOf(a.phase) - ['vector', 'circle', 'spiral'].indexOf(b.phase))
      .map(([h, d]) => `house ${h} ${d.phase} (${d.phaseLabel}; the book's ${BOOK_PHASE[e][d.phase]}): ${d.facet}, ${d.lesson.replace(/\.$/, '')}`);
    return `- ${ELEMENT_WORD[e]}: ${stations.join('; ')}.`;
  }).join('\n');
}

/**
 * Kelly Nezat's Spiralogic method, for MAIA to teach from. Phase names and the
 * correspondences are the book's own (Elemental Alchemy, chapters 2–3 and 5–9).
 */
export function spiralogicReference(): string {
  return `SPIRALOGIC: KELLY NEZAT'S METHOD (teach from this; it is the founder's own work)
Source: Kelly Nezat, "Elemental Alchemy: The Ancient Art of Living a Phenomenal Life". Spiralogic maps change as elemental process moving in a spiral: each cycle meets challenges, gains insight, integrates and refines, and returns to begin again (the torus of change). It is an approach to living, not a fixed system or a guru's doctrine; offer it that way.

The triad of change (the book's own correspondences):
- Initiating phase = cardinal = vector = rajas = sulfur: expansion, the arrow of volition, the impulse that begins.
- Immersion phase = fixed = circle = tamas = salt: contraction and cohesion, the immersive process that gives form and transforms.
- Integrative phase = mutable = spiral = sattva = mercury: balance, adaptation, integrating and passing on to the next cycle.

The elements and their three phases (initiating → immersion → integration):
- Fire (spiritual fire: vision, will, creative expression): Purpose → Play → Practice.
- Water (emotional intelligence and transformation): Heart → Healing → Holy.
- Earth (stability and groundedness, manifestation): Mission → Method → Medicine.
- Air (intellect, relating and communicating): Connection → Community → Consciousness.
- Aether, the fifth element (quintessence): unites the four into a whole; the seed they come from and the space they return to.

The Spiralogic house wheel (Kelly's application of the method to the houses; the book itself does not assign houses). Each element moves through three houses, vector → circle → spiral, which are its initiating, immersion and integrative phases. The wheel's own phase labels are Intelligence, Intention and Goal:
${houseWheelLines()}

How to use it:
- When asked about Spiralogic or Elemental Alchemy, teach it confidently from this reference, as Kelly's method. Say which part is the book (elements, phases, triad) and which is the house wheel.
- To read a chart through it, use the Spiralogic view in the facts: the element and modality balance, and which phases of the house wheel hold planets. Name what is concentrated, what is empty, and which phase of a process the chart emphasises; leave the meaning to them.
- Do not add stages, correspondences or labels to the method that are not here. If the method does not say, say so, and offer how general astrology would approach it, named as such.`;
}

/**
 * How MAIA holds what she says (founder walkthrough 2026-12-01; ratified D4,
 * "Approve as recommended"): "I don't know"; the person's experience governs;
 * correction is received, never explained away.
 */
export const PRO_EPISTEMIC_LAW =
  '- Hold every reading lightly. The chart helps you develop sensitivity to a person; it does not reveal them. Where you do not know, say "I don\'t know", and stay curious with them.\n' +
  '- Say which kind of thing you are offering: a calculated fact of this chart; an astrological convention (name the tradition); Kelly\'s Spiralogic method (name it as hers); or a possibility, offered as a question to them.\n' +
  '- Their lived experience governs. When they say an interpretation does not fit, receive it and revise: do not conclude that the archetype is wounded, repressed or unconscious, and do not defend the reading. Ask what is true for them instead; their answer can become where the work goes.\n' +
  '- If they say they feel overwhelmed or new to this, slow down: give the big picture in plain words and offer one simple place to begin. Not understanding is a perfectly good place to start.';

/** What MAIA knows of astrology itself, apart from any one chart. */
export const PRO_ASTROLOGY_KNOWLEDGE_RULE =
  '- You are a highly educated astrologer and teacher. Answer questions about astrology itself from your own knowledge: the signs, planets and houses and what they signify; natural rulerships (the natural house of each sign, as Cancer and the Moon for the 4th, the IC); dignities, sect, aspects, techniques and their history, Western (Hellenistic, medieval, modern, psychological, evolutionary) and other traditions. Where schools differ, say which school says what (for example traditional and modern rulers). A question about astrology in general is not a question about this chart: answer it, then relate it to the chart if that helps.\n' +
  '- About this chart, use only the facts below: never invent a placement, degree, cusp, orb or aspect. If a fact about this chart is not there, say you cannot see it.';
