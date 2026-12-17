import {
  requestFieldsFor, describeInHand, sameInHand, parseShowItems, buildHighlightModel, aspectHighlighted,
  inHandStarters, plainForSpeech, voiceStatusMessage, micErrorMessage, mergeTranscript, describeShowItem,
  usesNatalSelection,
} from '../inHand';

describe('which readings use the natal selection (M1)', () => {
  it('natal, transits and progressions do; the rest do not, matching the server', () => {
    for (const s of ['natal', 'transits', 'progressed']) expect(usesNatalSelection(s)).toBe(true);
    for (const s of ['biwheel', 'composite', 'vedic', 'mayan', 'four-pillars', 'deep']) expect(usesNatalSelection(s)).toBe(false);
  });
});

describe('in-hand item to request fields', () => {
  it('sends nothing when nothing is in hand', () => expect(requestFieldsFor(null)).toEqual({}));
  it('sends a body as point', () => expect(requestFieldsFor({ kind: 'body', name: 'Moon' })).toEqual({ point: 'Moon' }));
  it('sends an aspect as focus with the type the grid showed', () => {
    expect(requestFieldsFor({ kind: 'aspect', a: 'Sun', b: 'Moon', type: 'conjunction' }))
      .toEqual({ focus: { kind: 'aspect', a: 'Sun', b: 'Moon', type: 'conjunction' } });
    expect(requestFieldsFor({ kind: 'aspect', a: 'Sun', b: 'Moon' })).toEqual({ focus: { kind: 'aspect', a: 'Sun', b: 'Moon' } });
  });
  it('sends a parallel (without its type) and a house', () => {
    expect(requestFieldsFor({ kind: 'parallel', a: 'Sun', b: 'Venus', type: 'parallel' })).toEqual({ focus: { kind: 'parallel', a: 'Sun', b: 'Venus' } });
    expect(requestFieldsFor({ kind: 'house', house: 4 })).toEqual({ focus: { kind: 'house', house: 4 } });
  });
});

describe('describing and comparing', () => {
  it('names what is in hand', () => {
    expect(describeInHand({ kind: 'aspect', a: 'Sun', b: 'Moon', type: 'conjunction' })).toBe('the Sun conjunction Moon');
    expect(describeInHand({ kind: 'house', house: 4 })).toBe('house 4');
    expect(describeInHand({ kind: 'body', name: 'Venus' })).toBe('Venus');
    expect(describeInHand({ kind: 'parallel', a: 'Sun', b: 'Mars', type: 'parallel' })).toBe('the Sun parallel Mars in declination');
  });
  it('treats a pair as the same in either order', () => {
    expect(sameInHand({ kind: 'aspect', a: 'Sun', b: 'Moon' }, { kind: 'aspect', a: 'Moon', b: 'Sun' })).toBe(true);
    expect(sameInHand({ kind: 'aspect', a: 'Sun', b: 'Moon' }, { kind: 'parallel', a: 'Sun', b: 'Moon' })).toBe(false);
    expect(sameInHand(null, null)).toBe(true);
    expect(sameInHand({ kind: 'house', house: 1 }, null)).toBe(false);
  });
});

describe('show items to highlight model', () => {
  it('keeps only well-formed items', () => {
    const items = parseShowItems([
      { kind: 'body', name: 'Moon' }, { kind: 'house', house: 13 }, { kind: 'house', house: 4 },
      { kind: 'aspect', a: 'Moon', b: 'Neptune', type: 'trine' }, { kind: 'aspect', a: 'Moon' }, null, 'x',
    ]);
    expect(items).toEqual([
      { kind: 'body', name: 'Moon' }, { kind: 'house', house: 4 }, { kind: 'aspect', a: 'Moon', b: 'Neptune', type: 'trine' },
    ]);
    expect(parseShowItems(undefined)).toEqual([]);
  });
  it('builds a model that supports several items', () => {
    const model = buildHighlightModel(parseShowItems([
      { kind: 'body', name: 'Moon' }, { kind: 'body', name: 'Sun' }, { kind: 'house', house: 4 },
      { kind: 'aspect', a: 'Moon', b: 'Neptune', type: 'trine' },
    ]));
    expect(model.active).toBe(true);
    expect([...model.bodies]).toEqual(['Moon', 'Sun']);
    expect(model.houses.has(4)).toBe(true);
    expect(aspectHighlighted(model, 'Neptune', 'Moon', 'trine')).toBe(true);
    expect(aspectHighlighted(model, 'Neptune', 'Moon', 'square')).toBe(false);
  });
  it('is inactive when empty', () => expect(buildHighlightModel([]).active).toBe(false));
  it('describes items for labels', () => {
    expect(describeShowItem({ kind: 'aspect', a: 'Moon', b: 'Neptune', type: 'trine' })).toBe('Moon trine Neptune');
  });
});

describe('item-aware starters', () => {
  it('offers none with nothing in hand', () => expect(inHandStarters(null, false)).toEqual([]));
  it('offers Ask and Mentor ways in for each kind', () => {
    expect(inHandStarters({ kind: 'aspect', a: 'Sun', b: 'Moon' }, false)).toContain('What does this aspect mean here?');
    expect(inHandStarters({ kind: 'aspect', a: 'Sun', b: 'Moon' }, false)).toContain('Show me where this sits on the wheel.');
    expect(inHandStarters({ kind: 'house', house: 4 }, true)).toContain('How does this house work in Spiralogic?');
    expect(inHandStarters({ kind: 'body', name: 'Venus' }, false)[0]).toContain('Venus');
    expect(inHandStarters({ kind: 'parallel', a: 'Sun', b: 'Mars' }, true).length).toBeGreaterThan(0);
  });
});

describe('voice helpers', () => {
  it('maps statuses to plain messages', () => {
    expect(voiceStatusMessage(410)).toContain('switched on');
    expect(voiceStatusMessage(401)).toContain('sign in');
    expect(voiceStatusMessage(500)).toContain('type your question');
  });
  it('maps microphone errors', () => {
    expect(micErrorMessage('NotAllowedError')).toContain('blocked');
    expect(micErrorMessage('NotFoundError')).toContain('No microphone');
    expect(micErrorMessage(undefined)).toContain('could not start');
  });
  it('puts a transcript in the box without losing what is there, within the limit', () => {
    expect(mergeTranscript('', ' hello ')).toBe('hello');
    expect(mergeTranscript('About this', 'the Moon')).toBe('About this the Moon');
    expect(mergeTranscript('', 'x'.repeat(700))).toHaveLength(600);
  });
  it('strips markdown for speech', () => {
    expect(plainForSpeech('## Title\n\n- **Bold** point\n- *soft* one')).toBe('Title\nBold point\nsoft one');
  });
});
