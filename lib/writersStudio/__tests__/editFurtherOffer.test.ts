/**
 * Founder 2026-12-15: a proposal past the writer's Edit strength becomes an offer to go further, answered by the writer's own
 * "yes", never a detour to Preferences. The yes asks again for that one request; nothing is applied without "Use it".
 */
import fs from 'node:fs';
import path from 'node:path';
import { acceptsGoFurther, editFurtherOffer } from '../editStrength';

describe('editFurtherOffer', () => {
  it('asks, in the writer\'s names, and promises nothing changes', () => {
    const t = editFurtherOffer(1, 4);
    expect(t).toMatch(/beyond a light edit/);
    expect(t).toMatch(/more substantial rewrite/);
    expect(t).toMatch(/nothing changes on your page unless you choose it/);
    expect(t).not.toMatch(/Preferences/);
  });
});

describe('acceptsGoFurther', () => {
  it.each(['yes', 'Yes please', "Yes, let's see", 'show me', "let's explore it", 'go further', 'OK'])('accepts %p', (m) =>
    expect(acceptsGoFurther(m)).toBe(true));
  it.each(['no', 'not yet', "don't", 'yes?', 'yes but keep the second sentence', 'make it shorter', '', 'yesterday'])(
    'leaves %p as an ordinary message', (m) => expect(acceptsGoFurther(m)).toBe(false));
});

describe('the Write room wiring', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx'), 'utf8');
  it('takes the yes only for a standing offer on the same passage, typed, and clears the offer on any send', () => {
    expect(src).toMatch(/goFurtherOfferRef\.current = null;\n\s*const goingFurther = offer !== null && offer\.focusId === focusId && offer\.threadId === \(scopedEditorialThread\?\.threadId \?\? null\)\n\s*&& !requestOptions && acceptsGoFurther\(typed\)/);
  });
  it('uses the stronger level for that one request only, and never writes the saved preference', () => {
    expect(src).toMatch(/latitude: latitudeForTurn,/);
    const start = src.indexOf('const goingFurther');
    expect(src.slice(start, start + 900)).not.toMatch(/setEditLatitude/);
  });
  it('no longer sends the writer to Preferences for a too-big edit', () => {
    expect(src).not.toMatch(/editTooStrongMessage\(/);
    expect(src).toMatch(/setEditorialFailure\(editFurtherOffer\(latitudeForTurn, outcome\.scope\.wouldPassAtLatitude\)\)/);
  });
});
