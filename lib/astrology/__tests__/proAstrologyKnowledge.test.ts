/**
 * MAIA in Astrology Studio knows astrology and Kelly's Spiralogic method, and
 * still never invents a fact about the chart in front of her (founder,
 * 2026-12-01). Fixture chart only: fictional, no member data.
 */
import type { BirthChart, PlanetPosition } from '../proEphemerisCalculator';
import {
  PRO_ASTROLOGY_KNOWLEDGE_RULE, dignityFacts, houseCuspFacts, houseSystemLabel, spiralogicChartFacts, spiralogicReference,
} from '../proAstrologyKnowledge';
import { PRO_ASK_VIEWS, chartFacts, proAskSystemPrompt, proDeepSystemPrompt } from '../proAskMaiaSections';

const at = (sign: string, degree: number, house: number): PlanetPosition => ({ sign, degree, house, retrograde: false });

// Cusps cast so that Aries/Libra and Cancer/Capricorn hold no cusp.
const CUSPS = [179.6, 210, 240, 269.6, 300, 330, 359.6, 30, 60, 89.6, 120, 150];

function fixture(houses: number[] = CUSPS): BirthChart {
  return {
    sun: at('Leo', 9, 11), moon: at('Leo', 3, 11), mercury: at('Leo', 20, 11), venus: at('Leo', 15, 11),
    mars: at('Virgo', 14, 12), jupiter: at('Taurus', 20, 8), saturn: at('Leo', 5, 11),
    uranus: at('Scorpio', 10, 2), neptune: at('Sagittarius', 10, 3), pluto: at('Libra', 5, 1),
    chiron: at('Taurus', 25, 8), northNode: at('Cancer', 1, 10), southNode: at('Capricorn', 1, 4),
    lilith: at('Aries', 2, 7), ceres: at('Gemini', 4, 9),
    ascendant: { sign: 'Virgo', degree: 29.6 }, midheaven: { sign: 'Gemini', degree: 29.583 },
    houses, aspects: [],
  };
}

describe('house cusps and rulers', () => {
  const text = houseCuspFacts(fixture(), houseSystemLabel('porphyry'));

  it('names the house system and all twelve cusps', () => {
    expect(text).toContain('House cusps (Porphyry houses):');
    for (let h = 1; h <= 12; h += 1) expect(text).toMatch(new RegExp(`\\n    ${h}: `));
  });

  it('gives each cusp its ruler and where the ruler is', () => {
    expect(text).toContain('4: Sagittarius 29°36′, ruler Jupiter in Taurus, house 8');
    expect(text).toContain('1: Virgo 29°36′, ruler Mercury in Leo, house 11');
  });

  it('gives traditional and modern rulers where they differ', () => {
    expect(text).toContain('2: Scorpio 0°00′, ruler Mars in Virgo, house 12 (traditional), Pluto in Libra, house 1 (modern)');
  });

  it('names the signs that hold no cusp, and the house each lies within', () => {
    expect(text).toContain('Signs holding no cusp (intercepted): Aries (within house 7), Cancer (within house 10), Libra (within house 1), Capricorn (within house 4)');
  });

  it('names the signs on two cusps', () => {
    expect(text).toContain('Signs on two cusps: Gemini (houses 9 and 10), Virgo (houses 1 and 12), Sagittarius (houses 3 and 4), Pisces (houses 6 and 7)');
  });

  it('states the angular-house rule so a body\'s house is not read as contradicting its cusp', () => {
    expect(text).toContain('within 5° before the 1st, 4th, 7th or 10th cusp as in that angular house');
  });

  it('labels a composite chart\'s equal houses', () => {
    expect(chartFacts(fixture(), 'Composite chart', { houseSystem: houseSystemLabel('equal') })).toContain('House cusps (Equal houses):');
  });

  it('says nothing rather than guess when the chart has no twelve cusps', () => {
    expect(houseCuspFacts(fixture([]), 'Porphyry')).toBe('');
    expect(houseCuspFacts(fixture([0, 30, Number.NaN, 90, 120, 150, 180, 210, 240, 270, 300, 330]), null)).toBe('');
  });

  it('labels only known house systems', () => {
    expect(houseSystemLabel('whole-sign')).toBe('Whole Sign');
    expect(houseSystemLabel('made-up')).toBeNull();
    expect(houseSystemLabel(undefined)).toBeNull();
  });
});

describe('essential dignity', () => {
  it('names each classical planet\'s dignity by sign', () => {
    const text = dignityFacts(fixture());
    expect(text).toContain('Sun in Leo, domicile');
    expect(text).toContain('Saturn in Leo, detriment');
    expect(text).toContain('Moon in Leo, peregrine');
  });

  it('gets the cases MAIA once got wrong from memory right: Moon in Scorpio is fall, not detriment', () => {
    const c = fixture();
    c.moon = { sign: 'Scorpio', degree: 23, house: 1, retrograde: false };
    c.mercury = { sign: 'Virgo', degree: 5, house: 12, retrograde: false };
    c.venus = { sign: 'Virgo', degree: 9, house: 12, retrograde: false };
    const text = dignityFacts(c);
    expect(text).toContain('Moon in Scorpio, fall');
    expect(text).toContain('Mercury in Virgo, domicile and exaltation');
    expect(text).toContain('Venus in Virgo, fall');
    expect(text).not.toContain('Moon in Scorpio, detriment');
  });
});

describe('the Spiralogic view of a chart', () => {
  const text = spiralogicChartFacts(fixture());

  it('counts elements and modalities by sign', () => {
    expect(text).toContain('Fire 6 (Sun, Moon, Mercury, Venus, Saturn, Neptune)');
    expect(text).toContain('Earth 3 (Mars, Jupiter, Ascendant)');
  });

  it('places bodies on the house wheel, each element vector → circle → spiral', () => {
    expect(text).toContain('Water: house 4 vector (initiating: Heart) South Node → house 8 circle (immersion: Healing) Jupiter, Chiron → house 12 spiral (integrative: Holy) Mars');
    expect(text).toContain('Air: house 7 vector (initiating: Connection) empty → house 11 circle (immersion: Community) Sun, Moon, Mercury, Venus, Saturn → house 3 spiral (integrative: Consciousness) Neptune');
    expect(text).toContain('Fire: house 1 vector (initiating: Purpose) Pluto → house 5 circle (immersion: Play) empty → house 9 spiral (integrative: Practice) empty');
  });
});

describe('the Spiralogic reference', () => {
  const ref = spiralogicReference();

  it('teaches the book\'s own phases and triad', () => {
    expect(ref).toContain('Fire (spiritual fire: vision, will, creative expression): Purpose → Play → Practice');
    expect(ref).toContain('Water (emotional intelligence and transformation): Heart → Healing → Holy');
    expect(ref).toContain('Earth (stability and groundedness, manifestation): Mission → Method → Medicine');
    expect(ref).toContain('Air (intellect, relating and communicating): Connection → Community → Consciousness');
    expect(ref).toContain('Initiating phase = cardinal = vector');
    expect(ref).toContain('Integrative phase = mutable = spiral');
  });

  it('teaches the house wheel as Kelly\'s application, distinct from the book', () => {
    expect(ref).toContain('the book itself does not assign houses');
    expect(ref).toContain('house 4 vector (Intelligence; the book\'s initiating: Heart): Emotional Intelligence');
    expect(ref).toContain('Do not add stages, correspondences or labels to the method that are not here');
  });
});

describe('what MAIA is told', () => {
  const prompt = proAskSystemPrompt('natal', chartFacts(fixture(), 'Natal chart', { houseSystem: 'Porphyry', spiralogic: true }), {});

  it('answers astrology itself from knowledge', () => {
    expect(prompt).toContain(PRO_ASTROLOGY_KNOWLEDGE_RULE);
    expect(prompt).toContain('Cancer and the Moon for the 4th');
    expect(prompt).toContain('A question about astrology in general is not a question about this chart');
  });

  it('still never invents a fact about this chart', () => {
    expect(prompt).toContain('About this chart, use only the facts below: never invent a placement, degree, cusp, orb or aspect');
    expect(prompt).not.toContain('Use only the facts below. If something is not there, say you can\'t see it.');
  });

  it('carries the Spiralogic reference, the cusps and the chart\'s Spiralogic view', () => {
    expect(prompt).toContain('SPIRALOGIC: KELLY NEZAT\'S METHOD');
    expect(prompt).toContain('House cusps (Porphyry houses):');
    expect(prompt).toContain('Spiralogic view of this chart');
  });

  it('keeps every safety rule', () => {
    expect(prompt).toContain('Do not predict events, deaths, illness');
    expect(prompt).toContain('do not assign meanings to its days: those belong to living daykeepers');
    expect(prompt).toContain('you are not a crisis service');
    expect(prompt).toContain('do not ask for them or for birth details');
  });

  it('gives the Spiralogic reference only where the facts carry a Western chart', () => {
    expect(proAskSystemPrompt('vedic', 'x', {})).not.toContain('SPIRALOGIC: KELLY NEZAT\'S METHOD');
    expect(proAskSystemPrompt('four-pillars', 'x', {})).not.toContain('SPIRALOGIC: KELLY NEZAT\'S METHOD');
    expect(proAskSystemPrompt('composite', 'x', {})).toContain('SPIRALOGIC: KELLY NEZAT\'S METHOD');
  });

  it('sees the Spiralogic house wheel', () => {
    expect(PRO_ASK_VIEWS['house-wheel'].sees).toBe(true);
    const wheel = proAskSystemPrompt('natal', 'x', { view: 'house-wheel' });
    expect(wheel).not.toContain('You are not given that view\'s own figures');
  });

  it('the deep reading draws on knowledge but invents nothing', () => {
    const deep = proDeepSystemPrompt('x', null);
    expect(deep).toContain('Draw on your full knowledge of astrology');
    expect(deep).toContain('never invent a placement, degree, cusp, orb or aspect');
  });

  it('adds the Spiralogic view only on request, cusps always', () => {
    const plain = chartFacts(fixture(), 'Natal chart');
    expect(plain).toContain('House cusps:');
    expect(plain).not.toContain('Spiralogic view');
  });
});
