import type { Metadata } from 'next';
import { OG_SIZE, SOULLAB_AMBER, type OgCardProps } from '@/lib/og/ogCard';

/**
 * Soul Portrait link preview — what a messaging app shows when a portrait link
 * is pasted (the Open Graph / Twitter tags), as distinct from the browser-tab
 * title.
 *
 * Why this exists: a route's `title` / `description` do NOT reach the preview.
 * Next.js inherits the root layout's `openGraph` object whole, so every portrait
 * link unfurled as the site-wide "Soullab — We build for the soul" card
 * (witnessed on production 2026-12-03). A route must return its own `openGraph`
 * and `twitter` blocks to be identifiable by the person receiving it.
 *
 * Two deliberate limits:
 *   · The TEXT is passed in by the route, which has already applied its own
 *     gates (published + consent-live on the delivery surface). This helper adds
 *     no name of its own and reads no portrait.
 *   · The IMAGE is one shared, static card with no per-person content. A preview
 *     image is fetched by anyone holding the link and is shown before the link
 *     is opened, so nothing from inside a portrait is put in it.
 */

/**
 * Served from OUTSIDE the `/soul-portrait/` namespace on purpose. That prefix is
 * the Path B login gate (config/accessMatrix.ts): an image under it redirects an
 * unfurling client to /signin, and the preview silently falls back to nothing.
 * Keeping the card elsewhere leaves the portrait gate untouched.
 */
export const PORTRAIT_CARD_PATH = '/og/soul-portrait/opengraph-image';

/** The one card every portrait link shows. A category, never an identifier. */
export const PORTRAIT_CARD: OgCardProps = {
  eyebrow: 'Soul Portrait',
  title: 'A Spiralogic Soul Portrait',
  subtitle: 'Patterns to work with, never a prediction.',
  accent: SOULLAB_AMBER,
};

/**
 * The name as it may appear in a link preview. A minor is shown by first name
 * only (founder ruling — Kelly, 2026-12-03): the preview is displayed in the
 * message thread before the link is opened, to whoever can see that thread,
 * which is a wider audience than the person the link was handed to.
 */
export function previewName(name: string, isMinor?: boolean | null): string {
  if (!isMinor) return name;
  return name.trim().split(/\s+/)[0] || name;
}

export function portraitLinkPreview(
  title: string,
  description: string,
): Pick<Metadata, 'openGraph' | 'twitter'> {
  return {
    openGraph: {
      type: 'website',
      siteName: 'Soullab',
      title,
      description,
      images: [{ url: PORTRAIT_CARD_PATH, ...OG_SIZE, alt: PORTRAIT_CARD.title }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [PORTRAIT_CARD_PATH],
    },
  };
}
