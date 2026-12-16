/**
 * #1819 — a request-body `userId` never selects a member; only the verified
 * session does. A claim naming a different member is refused.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: jest.fn(),
}));

import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { bindClaimToSession, resolveSessionBoundIdentity } from '../sessionBoundIdentity';

const SESSION = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const mockedGetMember = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;

describe('bindClaimToSession', () => {
  it('acts for the session member when the claim matches', () => {
    expect(bindClaimToSession(SESSION, SESSION)).toEqual({ ok: true, memberId: SESSION });
  });

  it('acts for the session member when there is no claim', () => {
    expect(bindClaimToSession(SESSION, undefined)).toEqual({ ok: true, memberId: SESSION });
    expect(bindClaimToSession(SESSION, '')).toEqual({ ok: true, memberId: SESSION });
    expect(bindClaimToSession(SESSION, 'guest')).toEqual({ ok: true, memberId: SESSION });
    expect(bindClaimToSession(SESSION, 'anon:abc')).toEqual({ ok: true, memberId: SESSION });
  });

  it('refuses a claim that names a different member than the session', () => {
    expect(bindClaimToSession(SESSION, OTHER)).toEqual({ ok: false, reason: 'identity_mismatch' });
  });

  it('never lets a claim stand in for a missing session', () => {
    expect(bindClaimToSession(null, OTHER)).toEqual({ ok: true, memberId: null });
    expect(bindClaimToSession(null, { id: OTHER })).toEqual({ ok: true, memberId: null });
  });
});

describe('resolveSessionBoundIdentity', () => {
  const req = {} as any;
  afterEach(() => mockedGetMember.mockReset());

  it('resolves to the verified session member', async () => {
    mockedGetMember.mockResolvedValue(SESSION);
    await expect(resolveSessionBoundIdentity(req, SESSION)).resolves.toEqual({ ok: true, memberId: SESSION });
    expect(mockedGetMember).toHaveBeenCalledWith(req);
  });

  it('refuses a mismatching claim', async () => {
    mockedGetMember.mockResolvedValue(SESSION);
    await expect(resolveSessionBoundIdentity(req, OTHER)).resolves.toEqual({ ok: false, reason: 'identity_mismatch' });
  });

  it('ignores the claim without a session', async () => {
    mockedGetMember.mockResolvedValue(null);
    await expect(resolveSessionBoundIdentity(req, OTHER)).resolves.toEqual({ ok: true, memberId: null });
  });
});
