/**
 * ADULTS-ONLY-01 · /api/members/attest-age: session-owned 18+ attestation.
 * Fictional member and dates only.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { NextRequest } from 'next/server';

const MEMBER_ID = '00000000-0000-4000-8000-000000000018';
const mockDeriveVerifiedAccess = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>>();

jest.mock('@/lib/db/postgres', () => ({
  query: (...args: [string, unknown[]?]) => mockQuery(...args),
}));
jest.mock('@/lib/auth/verifiedAccess', () => ({
  deriveVerifiedAccess: (...args: unknown[]) => mockDeriveVerifiedAccess(...args),
}));

import { GET, POST } from '../route';

function req(method: 'GET' | 'POST', body?: unknown, origin = 'http://localhost') {
  return new NextRequest('http://localhost/api/members/attest-age', {
    method,
    headers: {
      origin,
      'sec-fetch-site': origin === 'http://localhost' ? 'same-origin' : 'cross-site',
      'content-type': 'application/json',
    },
    ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
  });
}

// Fictional member row + the canonical append-only member_age_attestations log (#1900).
let member: { id: string; birth_date: string | null };
let attestations: Array<{ age_band: 'adult' | 'minor'; supervision_attested: boolean; studio_path: string | null }>;

beforeEach(() => {
  jest.clearAllMocks();
  member = { id: MEMBER_ID, birth_date: null };
  attestations = [];
  mockDeriveVerifiedAccess.mockResolvedValue({ authenticated: true, memberId: MEMBER_ID, tier: 'free', roles: ['member'] });
  mockQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (String(params[0]) !== member.id) return { rows: [], rowCount: 0 };
    if (/SELECT birth_date FROM members/.test(sql)) return { rows: [{ birth_date: member.birth_date }], rowCount: 1 };
    if (/FROM member_age_attestations/.test(sql)) {
      const last = attestations[attestations.length - 1];
      return last ? { rows: [last], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (/INSERT INTO member_age_attestations/.test(sql)) {
      attestations.push({ age_band: params[1] as 'adult', supervision_attested: params[2] as boolean, studio_path: params[3] as null });
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`unexpected SQL: ${sql}`);
  });
});

describe('/api/members/attest-age', () => {
  it('GET reports unattested, then POST appends ONE adult row through the canonical owner', async () => {
    expect(await (await GET(req('GET'))).json()).toEqual({ standing: 'unattested' });
    const res = await POST(req('POST', { confirmed: true }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ standing: 'adult' });
    expect(attestations).toEqual([{ age_band: 'adult', supervision_attested: false, studio_path: null }]);
    await POST(req('POST', { confirmed: true }));
    expect(attestations).toHaveLength(1);
  });

  it('⛔ a recorded birth date under 18 cannot be attested past, and nothing is written', async () => {
    member.birth_date = '2012-03-03';
    const res = await POST(req('POST', { confirmed: true }));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ADULTS_ONLY');
    expect(attestations).toHaveLength(0);
    expect((await (await GET(req('GET'))).json()).standing).toBe('minor');
  });

  it('a member whose latest Studio attestation was a supervised minor may now state adulthood (no birth date)', async () => {
    attestations.push({ age_band: 'minor', supervision_attested: true, studio_path: 'college-essay' });
    expect((await (await GET(req('GET'))).json()).standing).toBe('minor');
    const res = await POST(req('POST', { confirmed: true }));
    expect(res.status).toBe(200);
    expect(attestations).toHaveLength(2);
  });

  it('requires an explicit confirmation', async () => {
    expect((await POST(req('POST', { confirmed: 'yes' }))).status).toBe(400);
    expect(attestations).toHaveLength(0);
  });

  it('refuses a conflicting member claim and cross-origin mutation', async () => {
    expect((await POST(req('POST', { confirmed: true, memberId: 'someone-else' }))).status).toBe(403);
    expect((await POST(req('POST', { confirmed: true }, 'https://evil.example'))).status).toBe(403);
    expect(attestations).toHaveLength(0);
  });

  it('refuses unauthenticated callers', async () => {
    mockDeriveVerifiedAccess.mockResolvedValue({ authenticated: false, memberId: null, reason: 'no_credential' });
    expect((await GET(req('GET'))).status).toBe(401);
    expect((await POST(req('POST', { confirmed: true }))).status).toBe(401);
  });

  it('fails closed when the store is unavailable', async () => {
    mockQuery.mockRejectedValue(new Error('db down'));
    expect((await (await GET(req('GET'))).json()).standing).toBe('unknown');
    expect((await POST(req('POST', { confirmed: true }))).status).toBe(503);
  });
});
