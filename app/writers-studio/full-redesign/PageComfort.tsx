'use client';
/**
 * Founder 2026-12-15: text size and page width, right on the page. The same reading-size preference Preferences sets
 * (one owner, lib/writersStudio/readingSizePreference.ts) plus the page width. Device-local; no member content.
 */
import { useRef } from 'react';
import { setStudioReadingSize, type StudioReadingSize } from '@/lib/writersStudio/readingSizePreference';
import { setStudioPageWidth, type StudioPageWidth } from '@/lib/writersStudio/pageWidthPreference';

const SIZES: readonly StudioReadingSize[] = ['large', 'larger', 'largest'];
const SIZE_NAMES: Record<StudioReadingSize, string> = { large: 'Standard', larger: 'Larger', largest: 'Largest' };
const WIDTHS: { id: StudioPageWidth; name: string }[] = [
  { id: 'standard', name: 'Standard' }, { id: 'wide', name: 'Wide' }, { id: 'wider', name: 'Wider' },
];

export default function PageComfort({ size, width }: { size: StudioReadingSize; width: StudioPageWidth }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const at = SIZES.indexOf(size);
  return (
    <details className="nb-comfort" ref={ref} data-page-comfort>
      <summary aria-label="Text size and page width" title="Text size and page width"><span aria-hidden="true">Aa</span></summary>
      <div className="nb-comfort-body" role="group" aria-label="Text size and page width">
        <div className="nb-comfort-row">
          <span className="nb-comfort-label">Text</span>
          <button type="button" data-comfort-smaller aria-label="Smaller text" disabled={at <= 0}
            onClick={() => setStudioReadingSize(SIZES[Math.max(0, at - 1)])}>A−</button>
          <span className="nb-comfort-value" aria-live="polite">{SIZE_NAMES[size]}</span>
          <button type="button" data-comfort-larger aria-label="Larger text" disabled={at >= SIZES.length - 1}
            onClick={() => setStudioReadingSize(SIZES[Math.min(SIZES.length - 1, at + 1)])}>A+</button>
        </div>
        <div className="nb-comfort-row">
          <span className="nb-comfort-label">Page</span>
          {WIDTHS.map((w) => (
            <button key={w.id} type="button" data-comfort-width={w.id} aria-pressed={width === w.id}
              onClick={() => setStudioPageWidth(w.id)}>{w.name}</button>
          ))}
        </div>
      </div>
    </details>
  );
}
