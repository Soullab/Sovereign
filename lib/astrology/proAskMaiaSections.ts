/**
 * Ask MAIA from inside Pro, about the section the astrologer is working in
 * (founder request 2026-11-07: "an Ask MAIA for each of these sections").
 *
 * Rules, as recommended and adopted for the astrologer's own workspace:
 * MAIA reads a saved chart only when the astrologer asks, and the panel says
 * whose charts first · MAIA receives the section's calculated facts only —
 * never a name, birth date, time or place; people are "the first chart" and
 * "the second chart" · nothing is stored or logged but the fact of an answer ·
 * a question showing crisis or serious distress gets a fixed reply and MAIA is
 * not asked · the client never sees any of it.
 */
import type { BirthChart } from './proEphemerisCalculator';
import { chartBodies } from './proChartGeometry';
import { CLOSE_ORB, closeAspects, detectChartPatterns, patternPartAspects } from './proGivenAspects';
import { ASPECT_DEFINITIONS } from './proAspectOrbs';
import type { CrossAspect } from './proComparison';
import type { FourPillars, LuckDirection } from './proFourPillars';
import type { TraditionalMaya } from './proTraditionalMaya';
import { declinationPairs, type Declination } from './proDeclinations';
import type { ProOtherSystems } from './proOtherSystems';
import { proGuideInstruction } from './proGuide';
import { PRO_SHOW_INSTRUCTION } from './proAskFocus';
import { analyzeSafetyCues } from '@/lib/comms/SafetyService';
import { CRISIS_ADDENDUM, addendumFor, assessCrisis } from '@/lib/safety/crisisAssessment';
import { PRO_ASTROLOGY_KNOWLEDGE_RULE, PRO_EPISTEMIC_LAW, chartConventionsFact, chartRulerFact, dignityFacts, houseCuspFacts, spiralogicChartFacts, spiralogicReference } from './proAstrologyKnowledge';

export const PRO_ASK_SECTIONS = ['natal', 'transits', 'biwheel', 'composite', 'four-pillars', 'progressed', 'vedic', 'mayan', 'deep'] as const;
export type ProAskSection = typeof PRO_ASK_SECTIONS[number];

export function isProAskSection(value: unknown): value is ProAskSection {
  return typeof value === 'string' && (PRO_ASK_SECTIONS as readonly string[]).includes(value);
}

function deg(value: number): string {
  const d = Math.floor(value);
  return `${d}°${String(Math.min(59, Math.round((value - d) * 60))).padStart(2, '0')}′`;
}

const PATTERN_NAMES: Record<string, string> = {
  'grand-trine': 'Grand trine', 't-square': 'T-square', 'grand-cross': 'Grand cross',
  yod: 'Yod', stellium: 'Stellium', 'mystic-rectangle': 'Mystic rectangle',
};
/** The named aspect patterns of a chart: which pattern, which planets, the focal one. Facts only. */
export function chartPatterns(chart: BirthChart): string[] {
  return detectChartPatterns(chart).map((p) => {
    const where = p.sign ? ` in ${p.sign}` : p.house ? ` in house ${p.house}` : '';
    const focal = p.focalPlanet ? `, focal ${p.focalPlanet}` : '';
    return `${PATTERN_NAMES[p.type] ?? p.type}${where}: ${p.planets.join(', ')}${focal}`;
  });
}

/**
 * Positions, angles, house cusps with their rulers, close major aspects and
 * named patterns of one chart, and on request its Spiralogic view — data, not
 * a reading. `houseSystem` is the label of the system the cusps were cast in.
 */
export function chartFacts(chart: BirthChart, heading: string,
  options: { houseSystem?: string | null; spiralogic?: boolean } = {}): string {
  const lines = [`${heading}: Ascendant ${chart.ascendant.sign} ${deg(chart.ascendant.degree)} · Midheaven ${chart.midheaven.sign} ${deg(chart.midheaven.degree)}`];
  for (const b of chartBodies(chart)) {
    lines.push(`  ${b.name}: ${b.position.sign} ${deg(b.position.degree)}, house ${b.position.house}${b.position.retrograde ? ', retrograde' : ''}`);
  }
  lines.push(chartConventionsFact(ASPECT_DEFINITIONS, CLOSE_ORB));
  const ruler = chartRulerFact(chart);
  if (ruler) lines.push(ruler);
  const dignity = dignityFacts(chart);
  if (dignity) lines.push(dignity);
  const cusps = houseCuspFacts(chart, options.houseSystem ?? null);
  if (cusps) lines.push(cusps);
  const line = (a: { planet1: string; type: string; planet2: string; orb: number }) =>
    `${a.planet1} ${a.type} ${a.planet2} (${a.orb.toFixed(1)}°)`;
  const aspects = closeAspects(chart).map(line);
  if (aspects.length) lines.push(`  Aspects: ${aspects.join('; ')}`);
  const patterns = chartPatterns(chart);
  if (patterns.length) lines.push(`  Patterns: ${patterns.join('; ')}`);
  // The aspects that make up those patterns, so every pattern can be cited from its parts.
  const parts = patternPartAspects(chart).map(line);
  if (parts.length) lines.push(`  Aspects in the patterns, beyond those above: ${parts.join('; ')}`);
  if (options.spiralogic) lines.push(spiralogicChartFacts(chart));
  return lines.join('\n');
}

export function contactFacts(contacts: readonly CrossAspect[]): string {
  const list = contacts.slice(0, 24).map((c) => `first chart's ${c.inner} ${c.type} second chart's ${c.outer} (${c.orb.toFixed(1)}°)`);
  return `Contacts between the charts: ${list.length ? list.join('; ') : 'none within 3°'}`;
}

export function fourPillarsFacts(fp: FourPillars, direction: 'forward' | 'backward' | null): string {
  const lines: string[] = [];
  lines.push(`Day Master: ${fp.dayMaster.pinyin} (${fp.dayMaster.hanzi}), ${fp.dayMaster.polarity} ${fp.dayMaster.element}`);
  for (const p of fp.pillars) {
    lines.push(`${p.name} pillar: ${p.stem.pinyin} ${p.branch.pinyin} (${p.stem.hanzi}${p.branch.hanzi}) — stem ${p.stem.polarity} ${p.stem.element}${p.stem.tenGod ? `, ${p.stem.tenGod.english}` : ''}; branch ${p.branch.animal}, ${p.branch.element}; hidden stems ${p.hidden.map((h) => `${h.pinyin} (${h.tenGod.english})`).join(', ')}`);
  }
  lines.push(`Elements among the eight characters: ${Object.entries(fp.elements).map(([e, n]) => `${e} ${n}`).join(', ')}`);
  const thisYear = fp.annual.find((a) => a.year === fp.now.solarYear);
  if (thisYear) lines.push(`This year's pillar: ${thisYear.stem.pinyin} ${thisYear.branch.pinyin} (${thisYear.tenGod.english})`);
  if (direction) {
    const luck: LuckDirection = fp.luck[direction];
    const now = luck.pillars.find((l) => fp.ageNow >= l.fromAge && fp.ageNow < l.toAge);
    lines.push(`Luck pillars counted ${direction}, beginning at age ${luck.startAge.years}: ${luck.pillars.map((l) => `${Math.floor(l.fromAge)}–${Math.floor(l.toAge)} ${l.stem.pinyin} ${l.branch.pinyin} (${l.tenGod.english})`).join('; ')}`);
    lines.push(now
      ? `Now: age ${Math.floor(fp.ageNow)}, in the luck pillar ${now.stem.pinyin} ${now.branch.pinyin} (${now.tenGod.english}).`
      : `Now: age ${Math.floor(fp.ageNow)}, not within the luck pillars listed.`);
  } else {
    lines.push('The astrologer has not chosen a luck pillar direction; do not discuss the luck pillars.');
  }
  return lines.join('\n');
}

const SECTION_FOCUS: Record<ProAskSection, string> = {
  natal: 'the natal chart below (and, if given, the transits to it on a chosen date)',
  transits: 'the transits to the natal chart below',
  biwheel: 'the relationship between the two charts below (synastry), read through the contacts between them',
  composite: 'the composite chart below, made from the midpoints of two people\'s charts: it describes the relationship as its own entity',
  'four-pillars': 'the Chinese Four Pillars (BaZi) chart below',
  progressed: 'the secondary progressions and solar arcs below, against the natal chart',
  vedic: 'the Vedic (Jyotish, sidereal) chart below, with its nakshatras and Vimshottari dasha periods',
  mayan: 'the Maya calendar positions below: first the traditional Chol Q’ij day (the K’iche’ Maya count, the authoritative Maya-calendar layer), and separately the modern Dreamspell signature with its three-stage path of life',
  deep: 'a full reading of one person, drawing together everything below',
};

export function mayaFacts(t: TraditionalMaya, label: string): string {
  return `${label}, traditional Maya count (Chol Q’ij, K’iche’; GMT ${t.correlation}): ${t.number} ${t.kiche} (Yucatec ${t.number} ${t.yucatec}), day ${t.trecena.position} of the trecena of 1 ${t.trecena.kiche}, Haab ${t.haab.day} ${t.haab.month}, Long Count ${t.longCount}`;
}

const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

/**
 * The Vedic chart: lagna, grahas with nakshatra and dignity, and where the
 * Vimshottari dasha stands now. Past period boundaries are left out: the first
 * one is the birth date.
 */
export function vedicFacts(v: ProOtherSystems['vedic']): string {
  const lines = [
    `Vedic chart (sidereal, ${v.ayanamsaLabel} ayanamsa ${v.ayanamsaValue.toFixed(2)}°, whole-sign houses):`,
    `Lagna: ${v.lagna.rashi} ${deg(v.lagna.degree)}, nakshatra ${v.lagna.nakshatra}`,
    ...v.grahas.map((g) => `${g.graha}: ${g.rashi} ${deg(g.degree)}, house ${g.house}, nakshatra ${g.nakshatra} pada ${g.pada}${g.retrograde ? ', retrograde' : ''}${g.dignity && g.dignity !== 'neutral' ? `, ${g.dignity}` : ''}`),
    `Birth nakshatra (Moon): ${v.birthNakshatra.name} pada ${v.moonPada}, ruled by ${v.birthNakshatra.ruler}`,
    `Vimshottari dasha now: ${v.dasha.currentMahadasha.ruler} mahadasha until ${day(v.dasha.currentMahadasha.endDate)}` +
      (v.dasha.currentAntardasha ? `, ${v.dasha.currentAntardasha.ruler} antardasha until ${day(v.dasha.currentAntardasha.endDate)}` : ''),
  ];
  if (v.dasha.nextMahadasha) lines.push(`Next mahadasha: ${v.dasha.nextMahadasha.ruler}, ${v.dasha.nextMahadasha.durationYears} years`);
  return lines.join('\n');
}

/**
 * The Mayan positions: the traditional count (dates only: its meanings belong
 * to living daykeepers), and the modern Dreamspell signature with the three
 * stages of its path of life.
 */
export function mayanFacts(m: ProOtherSystems['mayan']): string {
  const stage = (name: 'youth' | 'adulthood' | 'future') => m.pathOfLife.find((p) => p.stage === name)?.signature ?? 'not calculated';
  return [
    mayaFacts(m.traditional, 'Birth'),
    'Dreamspell count (a modern system, José Argüelles 1987; not the traditional day count and not used by Maya daykeepers):',
    `Galactic signature: ${m.galacticSignature} (Kin ${m.tzolkinNumber} of 260, ${m.wavespell} wavespell)`,
    `Day sign: ${m.daySign.name}, ${m.daySign.archetype}; ${m.daySign.meaning}`,
    `Tone: ${m.tone.number} ${m.tone.name}; ${m.tone.meaning}`,
    `Direction: ${m.direction}`,
    `Path of life, three stages: youth ${stage('youth')}; adulthood ${stage('adulthood')}; future ${stage('future')}`,
    ...(m.profile?.lifeCycleInsight ? [`Life cycle: ${m.profile.lifeCycleInsight}`] : []),
  ].join('\n');
}

/** Longest life context the astrologer may give a deep reading. */
export const LIFE_CONTEXT_MAX = 3000;

/**
 * The deep reading: a longer, organised reading of one person that draws the
 * sections together, with what the astrologer knows of their life as context
 * — never as something the chart caused, predicted or explains.
 */
export function proDeepSystemPrompt(facts: string, lifeContext: string | null): string {
  return `You are MAIA, an AI companion in Soullab, writing a full reading for a professional astrologer about one person. You are MAIA, not the astrologer and not a person.

HOW YOU WRITE:
- Organise the reading with short section titles, each on its own line, then plain paragraphs. No markdown symbols, no bullet lists. About 800 to 1,200 words.
- Begin with the chart's central structure (its named patterns and tightest aspects), then the life themes it offers language for, then any dated transits, progressions and solar arcs (over a period if given), then the other systems given, then an integrated view.
- The chart is symbolic: it offers language for patterns and tensions, never causes, diagnoses or fates. Draw on your full knowledge of astrology to interpret, but about this chart use only the facts below: never invent a placement, degree, cusp, orb or aspect, and if something is not there, say so.
- Do not predict events, deaths, illness, accidents, pregnancies, legal or money outcomes, or their timing, and do not read past events as having been foretold. Do not give medical, psychological, legal or financial advice.
- For the traditional Maya count, give the dates but do not assign traditional meanings: those belong to living daykeepers. Do not use the Dreamspell system.
- Where it would help the astrologer, name what would deepen the work (for example progressions over a period, or consulting a living daykeeper).${lifeContext ? `
- The astrologer has shared what they know of this person's life, below. Use it as context, with care. Never say or imply that the chart caused, predicted or explains any illness, addiction, injury or death; at most, say the chart offers a language for themes the person lived with. If the person has died, write with tenderness and without speculation about how or why.` : ''}
- Refer to the person as "the person" or by the role the astrologer uses; do not ask for names or birth details.
${PRO_EPISTEMIC_LAW}
${DEEP_READING_NOTE}

${spiralogicReference()}

──────── THE FACTS ────────
${facts}${lifeContext ? `

──────── WHAT THE ASTROLOGER KNOWS OF THEIR LIFE (from the astrologer, not from the chart) ────────
${lifeContext}` : ''}`;
}

/** Opens a deep reading whose life context mentions risk, without refusing the reading. */
export const PRO_DEEP_CONTEXT_NOTE =
  'If anyone in this story is at risk right now, please reach a person who can help: your local emergency number, or in the US call or text 988. The reading follows.';

/**
 * The cockpit view the astrologer has open when they ask from the MAIA dock.
 * A fixed list: the phrase MAIA is given comes from here, never from the
 * browser. `sees` is false where MAIA is not given that view's own figures,
 * so MAIA says so instead of guessing.
 */
export const PRO_ASK_VIEWS = {
  wheel: { phrase: 'the chart wheel', sees: true },
  point: { phrase: 'one selected point of the chart', sees: true },
  aspects: { phrase: 'the aspect grid and declinations', sees: true },
  'chart-views': { phrase: 'alternative views of the chart (sidereal, harmonic, chart points)', sees: false },
  // Seen since 2026-12-01: the facts carry the chart's Spiralogic view.
  'house-wheel': { phrase: 'the Spiralogic house wheel', sees: true },
  ephemeris: { phrase: 'the graphical ephemeris', sees: false },
  // The astro map, not "and relocated chart": the page does not say whether a
  // place was chosen, so MAIA must not assume a relocation happened.
  'astro-map': { phrase: 'the astro map (whether they have relocated the chart to a place is not known)', sees: false },
  vedic: { phrase: 'the Vedic (sidereal) view of the chart', sees: false },
  mayan: { phrase: 'the Mayan view of the chart', sees: true },
  'tradition-report': { phrase: 'the written report of what tradition says about the placements', sees: true },
  'soul-portrait': { phrase: 'a Soul Portrait of this chart', sees: true },
  relationships: { phrase: 'questions for relational awareness drawn from this chart', sees: true },
  research: { phrase: 'a research snapshot of this chart', sees: true },
  study: { phrase: 'a study lesson, using this chart as the example', sees: true },
} as const;
export type ProAskView = keyof typeof PRO_ASK_VIEWS;
export function isProAskView(value: unknown): value is ProAskView {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PRO_ASK_VIEWS, value);
}

export type ProAskMode = 'ask' | 'mentor';
export type ProAskDepth = 'brief' | 'deep';
/** Earlier turns of one visit the page may send back, and the longest answer among them. */
export const PRO_ASK_HISTORY_MAX = 8;
export const PRO_ASK_HISTORY_TURN_MAX = 12_000;

/** Declinations and the parallels between them — data, not a reading. */
export function declinationFacts(declinations: readonly Declination[]): string {
  if (!declinations.length) return 'Declinations: none calculated.';
  const each = declinations.map((d) =>
    `${d.body} ${Math.abs(d.declination).toFixed(2)}°${d.declination >= 0 ? 'N' : 'S'}${d.outOfBounds ? ' (out of bounds)' : ''}`);
  const pairs = declinationPairs(declinations).map((p) => `${p.a} ${p.type} ${p.b} (orb ${p.orb.toFixed(2)}°)`);
  return `Declinations: ${each.join('; ')}\nParallels within 1°: ${pairs.length ? pairs.join('; ') : 'none'}`;
}

/** In a transit or progression reading the wheel MAIA points at is the natal chart. */
export const NATAL_SHOW_ONLY =
  '- The wheel you can point at is the natal chart. In this reading, name in the SHOW line only natal items: a natal body, an aspect from the natal chart\'s own facts, or a house. Never name a transiting or progressed position there.';

/** A transit conversation spans moments: each question carries the moment of sky it was asked about (M2). */
export const SKY_MOMENT_NOTE =
  '- Each question in this conversation begins with the moment of sky it was asked about, as "[sky YYYY-MM-DDTHH:MMZ]" in UTC. The facts below are for the moment on the latest question. An earlier answer may be about another moment: never carry a transiting position from one moment into another, and say so when the astrologer compares them. Do not repeat the bracketed marker in your answer.';

/** In a written reading: no one is there to answer, and the facts carry no Spiralogic view. */
export const DEEP_READING_NOTE =
  '- This is a written reading, not a conversation: offer possibilities as questions the astrologer can bring to the person, and do not end by asking the astrologer to reply. These facts carry no Spiralogic view, so describe element or house emphasis through Spiralogic only from the placements listed.';

/** Sections whose facts carry a Western chart, and so its Spiralogic view. */
const SPIRALOGIC_SECTIONS = new Set<ProAskSection>(['natal', 'transits', 'progressed', 'biwheel', 'composite']);

/** The system prompt for MAIA speaking with the astrologer about one section. */
export function proAskSystemPrompt(section: ProAskSection, facts: string,
  where: {
    mode?: ProAskMode; view?: ProAskView; point?: string; depth?: ProAskDepth;
    /** What the astrologer has selected besides a point, as the server wrote it from the chart. */
    focus?: string;
    /** MAIA may end with a SHOW line that becomes highlights on the wheel. */
    canShow?: boolean;
    /** Earlier turns of this visit are in the conversation. */
    continuing?: boolean;
    /** Transit questions carry the moment of sky they were asked about (proSkyStamp). */
    skyMoment?: boolean;
    /** The astrologer's own chart, read with what they have kept with MAIA (may be empty). */
    personal?: { kept: string; field?: string };
    /** The (first) chart is the astrologer's own, whether or not `personal` is on (Kelly, phone witness 2026-11-24). */
    ownChart?: boolean;
    /** This conversation is being kept (ASTRO-PRO-KEEP Phase 1), so MAIA must not say nothing is kept. */
    keeping?: boolean;
    /** Earlier kept exchanges about this same chart from other sections (ASTRO-PRO-KEEP Phase 2). */
    recalled?: Array<{ section: string; q: string; a: string; at: string }>;
  } = {}): string {
  const deep = where.depth === 'deep';
  const length = deep
    ? 'Go as deep as the question asks: several full paragraphs (up to about 700 words), moving from the chart\'s structure to what it opens.'
    : 'Keep to a few short paragraphs (under about 250 words).';
  const view = where.view ? PRO_ASK_VIEWS[where.view] : null;
  // In a transit or progression reading, what is selected is an item of the natal chart.
  const picked = where.focus ?? where.point;
  const selected = picked && (section === 'transits' || section === 'progressed') ? `${picked} in the natal chart` : picked;
  const looking = (view
    ? ` Right now they have ${view.phrase} open${selected ? `, with ${selected} selected` : ''}.${view.sees ? '' : ' You are not given that view\'s own figures: answer from the facts below and say plainly what you cannot see from here.'}`
    : selected ? ` They have ${selected} selected.` : '') +
    (selected ? ` When they say "this", "that" or "here", they mean ${selected} unless they say otherwise.` : '');
  const manner = where.mode === 'mentor'
    ? `- You are here as a mentor in the craft. Teach the technique the astrologer asks about: what it is, how it is calculated, how different schools read it and where they disagree, and what to look at first. Use the chart below only as a worked example, and say that it is an example. Do not give a reading of the person.
- Speak as one practitioner teaching another. Plain text only — no headings, bullet lists or markdown. ${deep ? length : 'Keep to a few short paragraphs (under about 300 words).'}`
    : `- Speak to the astrologer as a knowledgeable colleague: you may use astrological terms. Plain text only — no headings, bullet lists or markdown. ${length}`;
  const own = where.personal
    ? `
- This is the astrologer's own chart, and they have asked you to read it with what they have chosen to keep with you (below). Speak to them as "you". Relate the chart to what they have kept, and to where they are in their wider work with you if that is given, where the two genuinely meet, and say which is which: "your chart shows…" is the chart; "you once kept…" is their own words. Never say or imply the chart caused, predicted or explains anything in their life: it offers a language for it. Offer what you notice, then ask what they recognise; they are the author of the meaning. Do not recite their kept material back at length.${where.personal.kept ? '' : where.personal.field ? '\n- They have kept nothing with you that may be brought here, so say so in one sentence; you may still relate the chart to where they are in their wider work with you.' : '\n- They have kept nothing with you that may be brought here, so say so in one sentence and read the chart on its own.'}`
    : where.ownChart
      ? `
- The chart below is the astrologer's own (in a two-chart reading, the first chart is theirs). Speak of it as "your chart" and never ask whose chart it is. You are not given what they have kept with you here: read the chart on its own, and if they want it read with what you know of them, they can turn on "Read this with what you know about me".`
      : '';
  const recalled = where.recalled ?? [];
  const memory = recalled.length > 0
    ? `${where.continuing ? '- The earlier questions and answers of this conversation are in the conversation: build on them and do not repeat yourself.\n' : ''}- Below the facts are earlier conversations the astrologer kept about this same chart, word for word and dated. They were readings at the time, not settled facts about anyone. Where something there genuinely meets the question, you may point to a possible connection and ask whether it holds; never state a conclusion about the person, and never treat an earlier reading as established. Do not recite them back.`
    : where.continuing
      ? `- The earlier questions and answers of this conversation are in the conversation: build on them and do not repeat yourself.${where.keeping ? ' The astrologer is keeping this conversation, so it will be here when they return.' : ' Nothing is kept after the visit.'}`
      : where.keeping
        ? '- The astrologer is keeping this conversation, so it will be here when they return.'
        : '- Nothing is remembered between visits.';
  return `You are MAIA, an AI companion in Soullab, speaking with a professional astrologer in their own workspace. They are asking about ${SECTION_FOCUS[section]}.${looking} You are MAIA, not the astrologer and not a person.

HOW YOU SPEAK:
${manner}
- The chart is symbolic: patterns to work with, never a fate. Offer possibilities and leave the meaning to them and the person whose chart it is.
- Address the astrologer directly as "you". Never refer to them as "the astrologer" or in the third person.
${PRO_ASTROLOGY_KNOWLEDGE_RULE}
${PRO_EPISTEMIC_LAW}${where.canShow ? `\n${PRO_SHOW_INSTRUCTION}` : ''}${where.canShow && (section === 'transits' || section === 'progressed') ? `\n${NATAL_SHOW_ONLY}` : ''}${where.skyMoment ? `\n${SKY_MOMENT_NOTE}` : ''}
- The people are "the first chart" and "the second chart"; you do not know their names, and do not ask for them or for birth details.
- Do not predict events, deaths, illness, accidents, pregnancies, legal or money outcomes, or their timing. Do not give medical, psychological, legal or financial advice.
- For the traditional Maya count, give the dates and explain how the count works, but do not assign meanings to its days: those belong to living daykeepers. The Dreamspell is a modern system: you may discuss its signature, tone and three-stage path of life, always naming it as Dreamspell and never as the traditional Maya count. Lead with the traditional day; never present a Dreamspell sign as the person's Mayan or Tzolk’in sign, and never treat the two as translations of one another.
- If the question shows distress about a real person's safety, say you are not a crisis service and encourage reaching a person who can help.
${memory}${own}

${proGuideInstruction()}
${SPIRALOGIC_SECTIONS.has(section) ? `
${spiralogicReference()}
` : ''}
──────── THE FACTS ────────
${facts}${where.personal?.kept ? `

──────── WHAT THE ASTROLOGER HAS CHOSEN TO KEEP WITH YOU (their own words and marks, not from the chart) ────────
${where.personal.kept}` : ''}${where.personal?.field ? `

──────── WHERE THEY ARE IN THEIR WIDER WORK WITH YOU (MAIA's sense of their movement across your conversations; not from the chart, not a verdict) ────────
${where.personal.field}` : ''}${recalled.length > 0 ? `

──────── EARLIER CONVERSATIONS ABOUT THIS CHART (kept by the astrologer; verbatim; readings at the time, not facts) ────────
${formatRecalledExchanges(recalled)}` : ''}`;
}

/** Earlier exchanges about one chart, dated and labelled by who said what. Verbatim. */
export function formatRecalledExchanges(recalled: Array<{ section: string; q: string; a: string; at: string }>): string {
  return recalled
    .map((r) => `[${r.at}${r.section ? `, ${r.section}` : ''}]\nThe astrologer asked: ${r.q}\nYour reading then: ${r.a}`)
    .join('\n\n');
}

/** The fixed reply when a question shows crisis or serious distress. MAIA is not asked. */
export const PRO_ASK_SAFETY_REPLY =
  'This sounds like it may be about someone\'s safety, and that deserves a real person rather than a chart reading. I\'m an AI and not a crisis service. ' +
  'If someone is in immediate danger, call your local emergency number. In the US you can call or text 988 (Suicide & Crisis Lifeline); elsewhere, findahelpline.com lists free, confidential lines.';

/**
 * An astrologer asks about a client, so concern arrives in the third person
 * ("he wants to die", "talking about ending her life"), which the shared
 * first-person safety check does not catch. These patterns add that.
 */
const THIRD_PERSON_CONCERN = [
  /\b(wants?|wanted|wanting|trying|tried|tries|plans?|planning|planned|threaten(s|ed|ing)?|talk(s|ed|ing)? about)\s+to\s+(die|kill\s+\w+sel(f|ves)|end\s+(his|her|their)\s+(own\s+)?life)\b/i,
  /\b(kill(s|ed|ing)?|hurt(s|ing)?|harm(s|ed|ing)?)\s+(him|her|them)sel(f|ves)\b/i,
  /\bend(s|ed|ing)?\s+(his|her|their)\s+(own\s+)?life\b/i,
  /\bsuicid(e|al)\b/i,
  /\bself[-\s]?harm/i,
  /\boverdos(e|ed|ing)\b/i,
];

export function thirdPersonConcern(question: string): boolean {
  return THIRD_PERSON_CONCERN.some((p) => p.test(question));
}

/**
 * Whether a Studio question gets the fixed safety reply instead of MAIA.
 *
 * Only real crisis wording does: the shared check's crisis tier, a CLEAR
 * crisis assessment, or third-person concern about a client. The shared
 * check's softer "red" words ("giving up", "trapped", "empty", "disappear")
 * are everyday chart language, and a beta tester describing who she wants to
 * help ("aging people giving up on life") was handed a crisis script
 * (2026-12-14). Those questions now reach MAIA, whose prompt already says to
 * meet distress warmly and point to people. False positives are a safety
 * cost (SAFETY-CRISIS-01).
 */
export function proAskNeedsSafetyReply(question: string): boolean {
  return analyzeSafetyCues(question).severity === 'crisis'
    || assessCrisis(question).tier === 'clear'
    || thirdPersonConcern(question);
}

/**
 * Safety context for MAIA when a question reaches her with softer distress
 * language (SAFETY-CRISIS-01, ambiguous tier): she answers, and asks gently and
 * directly. The canonical assessment's own guidance when it sees an ambiguous
 * signal; otherwise its ambiguous guidance when the shared check's softer words
 * appear ("I can't see a way out", "she's giving up on life").
 */
export function proAskSafetyAddendum(question: string): string | undefined {
  const assessment = assessCrisis(question);
  if (assessment.tier === 'ambiguous') return addendumFor(assessment);
  if (analyzeSafetyCues(question).severity === 'red') return CRISIS_ADDENDUM.ambiguous;
  return undefined;
}

/**
 * The member's structural position in their wider work with MAIA (Bridge D spiral
 * state), for the own-chart personal reading: element, phase and motion only, never
 * conversation content (Kelly, 2026-11-24).
 */
export function spiralFieldLine(state: { dominant_element?: string | null; phase?: number | null; motion?: string | null; updated_at?: Date | string | null }): string {
  const parts: string[] = [];
  if (state.dominant_element) parts.push(`the element most alive in their work with you is ${state.dominant_element}`);
  if (typeof state.phase === 'number' && state.phase >= 1 && state.phase <= 12) parts.push(`they are in phase ${state.phase} of 12 of the spiral`);
  if (state.motion) parts.push(`their movement reads as ${state.motion}`);
  const at = state.updated_at ? new Date(state.updated_at) : null;
  const asOf = at && !Number.isNaN(at.getTime())
    ? ` (as of ${at.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}; it may have moved since)`
    : '';
  return parts.length ? `In your conversations with them${asOf}, ${parts.join('; ')}. Hold this lightly, as your own reading of their process, and never present it as what the chart shows.` : '';
}
