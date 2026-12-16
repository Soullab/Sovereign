/**
 * The retired account routes answer 410 and do nothing else: no database
 * call, no cookie, no session — whatever the request carries.
 */
import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import { NextRequest } from 'next/server';

const mockQuery = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => mockQuery(...a) }));
const mockCreateSession = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/auth/serverSessions', () => ({
  createSession: (...a: unknown[]) => mockCreateSession(...a),
  setSessionCookie: jest.fn(),
  setAccessCookies: jest.fn(),
}));

import { POST as enterPOST } from '../enter/route';
import { POST as registerLocalPOST } from '../register-local/route';
import { POST as migratePOST, GET as migrateGET } from '../migrate-data/route';

const body = {
  email: 'someone@example.invalid',
  password: 'abcdef',
  username: 'someone',
  oldUserId: '00000000-0000-0000-0000-000000000001',
  newUserId: '00000000-0000-0000-0000-000000000002',
};
const post = (path: string) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

async function expectRetired(res: Response) {
  expect(res.status).toBe(410);
  expect(res.headers.get('set-cookie')).toBeNull();
  const json = (await res.json()) as Record<string, unknown>;
  expect(json.code).toBe('ROUTE_RETIRED');
  expect(json).not.toHaveProperty('member');
  expect(json).not.toHaveProperty('sessionToken');
}

describe('retired account routes', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockCreateSession.mockReset();
  });
  afterEach(() => {
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockCreateSession).not.toHaveBeenCalled();
  });

  it('POST /api/members/enter → 410, nothing created', async () => {
    await expectRetired(await (enterPOST as (r: NextRequest) => Promise<Response>)(post('/api/members/enter')));
  });
  it('POST /api/members/register-local → 410, nothing created', async () => {
    await expectRetired(
      await (registerLocalPOST as (r: NextRequest) => Promise<Response>)(post('/api/members/register-local')),
    );
  });
  it('POST and GET /api/members/migrate-data → 410, nothing moved', async () => {
    await expectRetired(await (migratePOST as (r: NextRequest) => Promise<Response>)(post('/api/members/migrate-data')));
    await expectRetired(
      await (migrateGET as (r: NextRequest) => Promise<Response>)(
        new NextRequest(`http://localhost/api/members/migrate-data?oldUserId=${body.oldUserId}`),
      ),
    );
  });
});
