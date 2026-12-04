import { ImageResponse } from 'next/og';
import { ogCard, OG_SIZE, OG_CONTENT_TYPE } from '@/lib/og/ogCard';
import { PORTRAIT_CARD } from '@/lib/soulPortrait/linkPreview';

// The shared Soul Portrait link-preview card (see lib/soulPortrait/linkPreview.ts).
// Renders from a constant — no request data, no portrait read, no name — so it is
// genuinely static, and the Capacitor build (output: 'export') can prerender it.
export const dynamic = 'force-static';
export const alt = PORTRAIT_CARD.title;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return new ImageResponse(ogCard(PORTRAIT_CARD), { ...OG_SIZE });
}
