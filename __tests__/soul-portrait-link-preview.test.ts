/**
 * Soul Portrait link preview — the tags a messaging app reads when a portrait
 * link is pasted.
 *
 * Why this test exists: the defect it guards is silent. A portrait route that
 * sets only `title` still renders a correct browser tab, while the link unfurls
 * as the site-wide Soullab card (production, 2026-12-03). And a card image
 * placed under `/soul-portrait/` looks right in a signed-in browser while an
 * unfurling client is redirected to /signin and gets no image at all.
 *
 * Pure functions, no DB, no mocks.
 */
import { matchRule } from '../config/accessMatrix';
import {
  PORTRAIT_CARD,
  PORTRAIT_CARD_PATH,
  portraitLinkPreview,
  previewName,
} from '../lib/soulPortrait/linkPreview';

describe('Soul Portrait link preview', () => {
  const title = 'Sample Person — A Spiralogic Soul Portrait';
  const description = 'A description.';
  const preview = portraitLinkPreview(title, description);

  it('carries the route title and description into both preview blocks', () => {
    expect(preview.openGraph).toMatchObject({ title, description });
    expect(preview.twitter).toMatchObject({ title, description });
  });

  it('points both blocks at the shared portrait card, not the site-wide image', () => {
    const og = JSON.stringify(preview.openGraph);
    const tw = JSON.stringify(preview.twitter);
    expect(og).toContain(PORTRAIT_CARD_PATH);
    expect(tw).toContain(PORTRAIT_CARD_PATH);
    expect(og).not.toContain('/og-image.png');
    expect(tw).not.toContain('/og-image.png');
  });

  it('adds no text of its own: only what the route passed in appears', () => {
    // The route applies the consent gate to the title. The helper must not be a
    // second place a name could enter the preview.
    const generic = portraitLinkPreview('Soul Portrait', description);
    expect(JSON.stringify(generic)).not.toContain('Sample Person');
  });

  it('shows a minor by first name only, and an adult in full', () => {
    expect(previewName('Sample Middle Person', true)).toBe('Sample');
    expect(previewName('  Sample Person', true)).toBe('Sample');
    expect(previewName('Sample Middle Person', false)).toBe('Sample Middle Person');
    expect(previewName('Sample Middle Person', undefined)).toBe('Sample Middle Person');
    expect(previewName('Sample', true)).toBe('Sample');
  });

  it('the shared card names a category, never a person', () => {
    expect(PORTRAIT_CARD.eyebrow).toBe('Soul Portrait');
    expect(PORTRAIT_CARD.title).toBe('A Spiralogic Soul Portrait');
  });

  it('the card is not served from behind the /soul-portrait/ login gate', () => {
    expect(PORTRAIT_CARD_PATH.startsWith('/soul-portrait/')).toBe(false);
    expect(matchRule(PORTRAIT_CARD_PATH)?.prefix).not.toBe('/soul-portrait/');
    // …and it is not gated by any other rule that requires a session.
    expect(matchRule(PORTRAIT_CARD_PATH)?.minTier).toBeUndefined();
  });

  it('leaves the Path B gate itself unchanged', () => {
    const rule = matchRule('/soul-portrait/not-a-real-person');
    expect(rule?.prefix).toBe('/soul-portrait/');
    expect(rule?.public).toBeFalsy();
  });
});
