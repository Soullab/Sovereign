/**
 * M2 (founder go-ahead 2026-12-02, #1893): a transit question carries the
 * moment of sky it read, so a kept transit conversation can tell dates apart.
 */
import { SKY_STAMP_LENGTH, splitSkyStamp, stampSkyMoment } from '../proSkyStamp';

describe('the moment of sky on a transit question', () => {
  it('stamps the UTC minute in front, and reads it back', () => {
    const q = stampSkyMoment('What does this open?', new Date('2026-12-02T19:00:42.123Z'));
    expect(q).toBe('[sky 2026-12-02T19:00Z] What does this open?');
    expect(splitSkyStamp(q)).toEqual({ at: '2026-12-02T19:00:00.000Z', text: 'What does this open?' });
  });

  it('never stamps twice, and leaves a question alone when the moment is not a date', () => {
    const once = stampSkyMoment('Q?', new Date('2026-01-01T00:00:00Z'));
    expect(stampSkyMoment(once, new Date('2027-01-01T00:00:00Z'))).toBe(once);
    expect(stampSkyMoment('Q?', new Date('not a date'))).toBe('Q?');
  });

  it('finds no moment in an ordinary question, even one that mentions the sky', () => {
    expect(splitSkyStamp('[sky tonight] what is up?')).toEqual({ at: null, text: '[sky tonight] what is up?' });
    expect(splitSkyStamp('What is in the sky?')).toEqual({ at: null, text: 'What is in the sky?' });
  });

  it('knows how long a stamp is', () => {
    expect(stampSkyMoment('', new Date('2026-12-02T19:00:00Z')).length).toBe(SKY_STAMP_LENGTH);
  });
});
