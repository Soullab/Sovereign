/**
 * /api/community/* is mapped in the access matrix (2026-12-11), so no route
 * rides the permissive unmapped default (#717). Member-scoped routes require a
 * session at the proxy; browse routes are explicitly public.
 */
import { describe, it, expect } from '@jest/globals';
import { checkAccess, matchRule } from '@/config/accessMatrix';

const MEMBER_SCOPED = [
  '/api/community/user-stats',
  '/api/community/commons/post',
  '/api/community/elemental-alchemy/journal',
  '/api/community/elemental-alchemy/ask',
  '/api/commons/contributions/orientation',
  '/api/community/elemental-alchemy/list',
  '/book-studio/read',
  '/book-studio/book',
];

const PUBLIC_BROWSE = [
  '/api/community/posts',
  '/api/community/search',
  '/api/community/territories',
  '/api/community/content',
  '/api/community/channels',
  '/api/community/commons/posts-list',
  '/api/community/commons/posts/1',
];

describe('access matrix — /api/community/*', () => {
  it.each(MEMBER_SCOPED)('%s is mapped and refuses a signed-out caller', (path) => {
    expect(matchRule(path)).not.toBeNull();
    const result = checkAccess(path, 'free', [], false);
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('unauthenticated');
  });

  it.each(MEMBER_SCOPED)('%s admits a signed-in free member', (path) => {
    expect(checkAccess(path, 'free', ['member'], true).allowed).toBe(true);
  });

  it.each(PUBLIC_BROWSE)('%s is mapped explicitly as public', (path) => {
    const rule = matchRule(path);
    expect(rule).not.toBeNull();
    expect(rule!.public).toBe(true);
  });
});
