/**
 * BOOK-AUTH-01 — the complete-book routes return their content only for a verified
 * member. The proxy lets iOS app requests load pages unauthenticated, so the
 * server-side layout check is what keeps the manuscript from signed-out callers.
 */
let member: string | null = null;
jest.mock('@/lib/auth/session', () => ({ getMemberIdIfAuthenticated: async () => member }));
jest.mock('next/navigation', () => ({
  redirect: (to: string) => { throw Object.assign(new Error('REDIRECT'), { to }); },
}));

import ReadLayout from '../read/layout';
import BookLayout from '../book/layout';

const CONTENT = 'MANUSCRIPT';
beforeEach(() => { member = null; });

describe.each([['/book-studio/read', ReadLayout], ['/book-studio/book', BookLayout]])('%s', (path, Layout) => {
  it('signed out: redirects to sign-in and returns no content', async () => {
    await expect(Layout({ children: CONTENT })).rejects.toMatchObject({ to: `/signin?next=${encodeURIComponent(path)}` });
  });
  it('signed in: returns the page content', async () => {
    member = '00000000-0000-4000-8000-0000000000e2';
    await expect(Layout({ children: CONTENT })).resolves.toBe(CONTENT);
  });
});
