/**
 * TEAM-INVITE-MAIL-01 — links are revocable and a revoked/expired/used link works nowhere.
 * Revoking deletes the row, so "revoked" and "never existed" are the same thing to every path.
 * Receiving the email grants nothing: accept still requires sign-in and an email match, and the old
 * token-only register route is closed (a new person signs up the normal way, then accepts).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/team/teamMembership', () => ({
  resolveTeamIdForInviter: jest.fn(async () => null),
  addMemberToTeam: jest.fn(async () => true),
  canInviteToTeam: jest.fn(),
  isTeamMember: jest.fn(async () => true),
}));

import { NextRequest } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { addMemberToTeam, canInviteToTeam } from '@/lib/team/teamMembership';
import { DELETE, POST as ACCEPT } from '../[token]/route';
import { POST as REGISTER } from '../[token]/register/route';

const mockAuth = getMemberIdFromRequest as jest.Mock;
const mockQuery = query as jest.Mock;
const mockCanInvite = canInviteToTeam as jest.Mock;

const ADMIN_OF_TEAM = '11111111-1111-4111-8111-111111111111';
const TEAM = '22222222-2222-4222-8222-222222222222';
const OTHER_TEAM = '99999999-9999-4999-8999-999999999999';
const params = (token: string) => ({ params: Promise.resolve({ token }) });
const call = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/team/invite/tok', {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });

type Invite = {
  id: string; email: string; accepted_at: string | null; expires_at: string;
  team_id: string | null; role: string | null; invited_by: string | null; invited_by_id?: string;
};
const future = () => new Date(Date.now() + 86_400_000).toISOString();
const past = () => new Date(Date.now() - 86_400_000).toISOString();
const live = (over: Partial<Invite> = {}): Invite => ({
  id: 'inv-1', email: 'guest@example.com', accepted_at: null, expires_at: future(),
  team_id: TEAM, role: 'member', invited_by: ADMIN_OF_TEAM, ...over,
});

let invite: Invite | null = null;
let globalAdmin = false;
let claimantEmail = 'guest@example.com';
let deleted = false;

beforeEach(() => {
  jest.clearAllMocks();
  invite = live();
  globalAdmin = false;
  claimantEmail = 'guest@example.com';
  deleted = false;
  mockAuth.mockResolvedValue(ADMIN_OF_TEAM);
  mockCanInvite.mockImplementation(async (teamId: string) => teamId === TEAM);
  mockQuery.mockImplementation(async (sql: string) => {
    const t = String(sql);
    if (/'team_admin' = ANY\(roles\)/.test(t)) return globalAdmin ? { rows: [{ '?column?': 1 }] } : { rows: [] };
    if (/^\s*SELECT team_id FROM team_invites/i.test(t)) {
      return { rows: invite && !invite.accepted_at && !deleted ? [{ team_id: invite.team_id }] : [] };
    }
    if (/DELETE FROM team_invites/i.test(t)) {
      if (invite && !invite.accepted_at && !deleted) { deleted = true; return { rows: [{ id: invite.id }] }; }
      return { rows: [] };
    }
    if (/FROM team_invites WHERE token/i.test(t)) return { rows: invite && !deleted ? [invite] : [] };
    if (/SELECT email FROM members WHERE id/i.test(t)) return { rows: [{ email: claimantEmail }] };
    if (/SELECT 1 FROM members WHERE LOWER\(username\)/i.test(t)) return { rows: [] };
    if (/INSERT INTO members/i.test(t)) return { rows: [{ id: 'new-member' }] };
    return { rows: [] };
  });
});

const wrote = (re: RegExp) => mockQuery.mock.calls.some((c) => re.test(String(c[0])));

describe('revoking an invite', () => {
  it('an owner/admin of the invite\'s own Co-Lab can revoke it', async () => {
    const res = await DELETE(call('DELETE'), params('tok-1'));
    expect(res.status).toBe(200);
    expect(mockCanInvite).toHaveBeenCalledWith(TEAM, ADMIN_OF_TEAM);
    expect(deleted).toBe(true);
  });
  it('an admin of a DIFFERENT Co-Lab cannot', async () => {
    invite = live({ team_id: OTHER_TEAM });
    const res = await DELETE(call('DELETE'), params('tok-1'));
    expect(res.status).toBe(403);
    expect(deleted).toBe(false);
  });
  it('a plain member (not owner/admin) cannot', async () => {
    mockCanInvite.mockResolvedValue(false);
    expect((await DELETE(call('DELETE'), params('tok-1'))).status).toBe(403);
    expect(deleted).toBe(false);
  });
  it('a legacy invite with no Co-Lab is revocable only by a global admin', async () => {
    invite = live({ team_id: null });
    expect((await DELETE(call('DELETE'), params('tok-1'))).status).toBe(403);
    expect(deleted).toBe(false);
    globalAdmin = true;
    expect((await DELETE(call('DELETE'), params('tok-1'))).status).toBe(200);
    expect(deleted).toBe(true);
  });
  it('a global admin still can revoke any invite (existing behaviour kept)', async () => {
    globalAdmin = true;
    invite = live({ team_id: OTHER_TEAM });
    expect((await DELETE(call('DELETE'), params('tok-1'))).status).toBe(200);
    expect(mockCanInvite).not.toHaveBeenCalled();
  });
  it('signed-out callers get 401 and an already-accepted invite cannot be revoked', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await DELETE(call('DELETE'), params('tok-1'))).status).toBe(401);
    mockAuth.mockResolvedValue(ADMIN_OF_TEAM);
    invite = live({ accepted_at: past() });
    expect((await DELETE(call('DELETE'), params('tok-1'))).status).toBe(403);
    expect(deleted).toBe(false);
  });
});

describe('a revoked, expired or used link does not work', () => {
  it('after revocation, accept says the invite is not found and grants nothing', async () => {
    expect((await DELETE(call('DELETE'), params('tok-1'))).status).toBe(200);
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(404);
    expect(addMemberToTeam).not.toHaveBeenCalled();
  });
  it('an expired link is refused by accept (410), with no membership and the invite left unaccepted', async () => {
    invite = live({ expires_at: past() });
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(410);
    expect(addMemberToTeam).not.toHaveBeenCalled();
    expect(wrote(/UPDATE team_invites SET accepted_at/i)).toBe(false);
  });
  it('an already-used link is refused by accept (409)', async () => {
    invite = live({ accepted_at: past() });
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(409);
    expect(addMemberToTeam).not.toHaveBeenCalled();
  });
});

describe('the token-only register route is closed', () => {
  const body = { name: 'G', username: 'guest', password: 'longenough1' };
  it('a live invite creates no account, no membership, no session, and answers 410 with a plain pointer', async () => {
    const res = await REGISTER();
    expect(res.status).toBe(410);
    const d = await res.json();
    expect(d.error).toMatch(/Sign in or create your account/i);
    expect(d.reason).toBe('invite_register_closed');
    expect(mockQuery).not.toHaveBeenCalled(); // not even a lookup
    expect(addMemberToTeam).not.toHaveBeenCalled();
    expect(res.headers.get('set-cookie')).toBeNull();
  });
  it.each([
    ['revoked', () => { invite = null; }],
    ['expired', () => { invite = live({ expires_at: past() }); }],
    ['used', () => { invite = live({ accepted_at: past() }); }],
    ['the inviter registering as the invitee', () => { mockAuth.mockResolvedValue(ADMIN_OF_TEAM); }],
  ])('%s: the answer is the same and nothing is created', async (_l, arrange) => {
    arrange();
    const res = await REGISTER();
    expect(res.status).toBe(410);
    expect(wrote(/INSERT INTO members/i)).toBe(false);
    expect(addMemberToTeam).not.toHaveBeenCalled();
  });
});

describe('delivery is not access', () => {
  it('holding a valid link is not enough: accept still requires sign-in', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(401);
    expect(addMemberToTeam).not.toHaveBeenCalled();
  });
  it('a signed-in member whose email differs from the invite\'s cannot use a forwarded link', async () => {
    claimantEmail = 'someone-else@example.com';
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(403);
    expect(addMemberToTeam).not.toHaveBeenCalled();
    expect(wrote(/UPDATE team_invites SET accepted_at/i)).toBe(false);
  });
  it('an existing account holder joins only by accepting, with the invited role', async () => {
    invite = live({ role: 'admin' });
    expect(addMemberToTeam).not.toHaveBeenCalled();
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(200);
    expect(addMemberToTeam).toHaveBeenCalledWith(TEAM, ADMIN_OF_TEAM, 'admin');
    expect(wrote(/UPDATE team_invites SET accepted_at/i)).toBe(true);
  });
  it('the matching member joins the Co-Lab the invite names, with the role it carries', async () => {
    invite = live({ role: 'viewer' });
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(200);
    expect(addMemberToTeam).toHaveBeenCalledWith(TEAM, ADMIN_OF_TEAM, 'viewer');
  });
});
