/**
 * #1819 — /api/oracle/conversation takes member identity only from the verified
 * session.
 *
 * Runtime: the lane is disabled (Sanctuary S2, ruling K4) and POST refuses with
 * 410 before reading the body or resolving anyone. The handler is invoked to
 * witness that a body identity claim reaches nothing.
 *
 * Source: the block behind the 410 is retained for the S5 decision. If it is
 * ever revived it must already be session-bound, so its identity seam is pinned
 * against the real source (comments stripped, so prose cannot satisfy a pin).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: jest.fn(),
}));
jest.mock('uuid', () => ({ v4: () => '00000000-0000-4000-8000-000000000000' }));
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async () => ({ rows: [] })),
}));

import { readFileSync } from 'fs';
import { join } from 'path';
import { NextRequest } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { POST } from '@/app/api/oracle/conversation/route';

const SESSION = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const src = readFileSync(join(__dirname, '..', 'app/api/oracle/conversation/route.ts'), 'utf8');
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
const postBody = code.slice(code.indexOf('export async function POST('));

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('oracle/conversation identity (#1819)', () => {
  it('refuses every POST, whatever identity the body claims, and resolves no one', async () => {
    (getMemberIdFromRequest as jest.Mock).mockResolvedValue(SESSION);
    const res = await POST(
      new NextRequest('http://localhost/api/oracle/conversation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'hi', userId: OTHER, sessionId: 's-1' }),
      }),
    );
    expect(res.status).toBe(410);
    expect(getMemberIdFromRequest).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('the retained block takes userId from the verified session, never from the body', () => {
    expect(postBody).not.toMatch(/const\s*\{[^}]*\buserId\b[^}]*\}\s*=\s*parsed/);
    expect(postBody).toMatch(/resolveSessionBoundIdentity\(\s*request\s*,\s*parsed\.userId\s*\)/);
    expect(postBody).toMatch(/const userId: string = identity\.memberId;/);
  });

  it('the retained block refuses a mismatch and a missing session before any member-scoped call', () => {
    const resolveAt = postBody.indexOf('resolveSessionBoundIdentity(');
    const mismatchAt = postBody.indexOf("unauthenticatedResponse('identity_mismatch')");
    const noSessionAt = postBody.indexOf("unauthenticatedResponse('auth_required')");
    const firstMemberUse = postBody.indexOf('checkAccess(');
    expect(resolveAt).toBeGreaterThan(-1);
    expect(mismatchAt).toBeGreaterThan(resolveAt);
    expect(noSessionAt).toBeGreaterThan(resolveAt);
    expect(firstMemberUse).toBeGreaterThan(Math.max(mismatchAt, noSessionAt));
  });
});
