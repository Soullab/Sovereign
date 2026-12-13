/**
 * BOOK-AUTH-01 — /book-studio/read and /book-studio/book show the public preview to
 * signed-out readers and the complete sale edition to signed-in members.
 */
jest.mock('server-only', () => ({}));
let member: string | null = null;
let saleText: string | null = 'FULL-SALE-EDITION';
const reads: Array<string | null> = [];
jest.mock('@/lib/auth/session', () => ({ getMemberIdIfAuthenticated: async () => member }));
jest.mock('@/lib/book/elementalAlchemyEdition', () => ({
  PUBLIC_PREVIEW_FILE: 'ELEMENTAL_ALCHEMY_PUBLIC_PREVIEW.md',
  readSaleEditionMarkdown: async (id: string | null) => { reads.push(id); if (!id) throw new Error('BOOK_MEMBER_REQUIRED'); return saleText; },
}));
jest.mock('../_lib/StudioMarkdown', () => ({ __esModule: true, default: () => null }));
jest.mock('../read/AnchorScrollHandler', () => ({ __esModule: true, default: () => null }));
jest.mock('../book/BookReader', () => ({ __esModule: true, default: ({ children }: { children: unknown }) => children }));

import ReadFlowPage from '../read/page';
import BookPage from '../book/page';

type El = { type?: unknown; props?: Record<string, unknown> };
function find(node: unknown, pred: (e: El) => boolean): El | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) { for (const n of node) { const f = find(n, pred); if (f) return f; } return null; }
  const e = node as El;
  if (pred(e)) return e;
  return find(e.props?.children, pred);
}
const markdownEl = (tree: unknown) => find(tree, (e) => !!e.props && 'file' in e.props);
const text = (tree: unknown) => JSON.stringify(tree, (_k, v) => (typeof v === 'function' ? undefined : v));

beforeEach(() => { member = null; saleText = 'FULL-SALE-EDITION'; reads.length = 0; });

describe.each([['/book-studio/read', ReadFlowPage], ['/book-studio/book', BookPage]])('%s', (path, Page) => {
  it('signed out: the public preview, no protected read, an invitation to sign in', async () => {
    const tree = await (Page as () => Promise<unknown>)();
    const md = markdownEl(tree)!;
    expect(md.props!.file).toBe('ELEMENTAL_ALCHEMY_PUBLIC_PREVIEW.md');
    expect(md.props!.markdown).toBeUndefined();
    expect(reads).toEqual([]);
    expect(text(tree)).toContain(`/signin?next=${encodeURIComponent(path)}`);
  });
  it('signed in: the complete sale edition', async () => {
    member = '00000000-0000-4000-8000-0000000000e2';
    const tree = await (Page as () => Promise<unknown>)();
    expect(markdownEl(tree)!.props!.markdown).toBe('FULL-SALE-EDITION');
    expect(reads).toEqual([member]);
    expect(text(tree)).not.toContain('/signin?next=');
  });
  it('signed in, edition not yet in private storage: the preview with a short note', async () => {
    member = '00000000-0000-4000-8000-0000000000e2'; saleText = null;
    const tree = await (Page as () => Promise<unknown>)();
    expect(markdownEl(tree)!.props!.markdown).toBeUndefined();
    expect(text(tree)).toContain('The complete book will be here soon.');
  });
});
