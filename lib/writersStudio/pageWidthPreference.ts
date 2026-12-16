/**
 * Founder 2026-12-15 ("enlarge the font and spread the field of edit… perfect for most but too small for others"):
 * how wide the writing page is. A device preference like reading size; it holds no member content.
 */
export type StudioPageWidth = 'standard' | 'wide' | 'wider';

export const STUDIO_PAGE_WIDTH_KEY = 'soullab.studio.page-width.v1';
export const STUDIO_PAGE_WIDTH_EVENT = 'soullab:studio-page-width-change';
export const DEFAULT_STUDIO_PAGE_WIDTH: StudioPageWidth = 'standard';
export const STUDIO_PAGE_WIDTHS: readonly StudioPageWidth[] = ['standard', 'wide', 'wider'];

export function isStudioPageWidth(value: unknown): value is StudioPageWidth {
  return value === 'standard' || value === 'wide' || value === 'wider';
}

export function readStudioPageWidth(): StudioPageWidth {
  if (typeof window === 'undefined') return DEFAULT_STUDIO_PAGE_WIDTH;
  try {
    const saved: unknown = window.localStorage.getItem(STUDIO_PAGE_WIDTH_KEY);
    return isStudioPageWidth(saved) ? saved : DEFAULT_STUDIO_PAGE_WIDTH;
  } catch {
    return DEFAULT_STUDIO_PAGE_WIDTH;
  }
}

export function setStudioPageWidth(width: StudioPageWidth): void {
  if (!isStudioPageWidth(width) || typeof window === 'undefined') return;
  try { window.localStorage.setItem(STUDIO_PAGE_WIDTH_KEY, width); } catch { /* the on-screen choice still works */ }
  window.dispatchEvent(new CustomEvent<StudioPageWidth>(STUDIO_PAGE_WIDTH_EVENT, { detail: width }));
}

export function subscribeStudioPageWidth(onChange: (width: StudioPageWidth) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const local = (event: Event) => {
    const next = (event as CustomEvent<unknown>).detail;
    onChange(isStudioPageWidth(next) ? next : DEFAULT_STUDIO_PAGE_WIDTH);
  };
  const remote = (event: StorageEvent) => {
    if (event.key !== STUDIO_PAGE_WIDTH_KEY) return;
    onChange(isStudioPageWidth(event.newValue) ? event.newValue : DEFAULT_STUDIO_PAGE_WIDTH);
  };
  window.addEventListener(STUDIO_PAGE_WIDTH_EVENT, local);
  window.addEventListener('storage', remote);
  return () => { window.removeEventListener(STUDIO_PAGE_WIDTH_EVENT, local); window.removeEventListener('storage', remote); };
}
