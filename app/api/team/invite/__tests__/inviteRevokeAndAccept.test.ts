/**
 * TEAM-INVITE-MAIL-01 — links are revocable and a revoked/expired/used link works nowhere.
 * Revoking deletes the row, so "revoked" and "never existed" are the same thing to every path.
 * Receiving the email grants nothing: accept still requires sign-in and an email match, and the old
 * token-only register route is closed (a new person signs up the normal way, then accepts).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => {
  const query = jest.fn();
  return { query, transaction: jest.fn(async (cb: (tx: { query: unknown }) => unknown) => cb({ query })) };
});
jest.mock('@/lib/team/teamMembership', () => ({
  resolveTeamIdForInviter: jest.fn(async () => null),
  addMemberToTeam: jest.fn(async () => true),
  canInviteToTeam: jest.fn(),
  isTeamMember: jest.fn(async () => true),
}));

import { NextRequest } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query, transaction } from '@/lib/db/postgres';
import { canInviteToTeam } from '@/lib/team/teamMembership';
import { DELETE, GET, POST as ACCEPT } from '../[token]/route';
import { POST as REGISTER } from '../[token]/register/route';

const mockAuth = getMemberIdFromRequest as jest.Mock;
const mockQuery = query as jest.Mock;
const mockCanInvite = canInviteToTeam as jest.Mock;

const ADMIN_OF_TEAM = '11111111-1111-4111-8111-111111111111';
const INVITEE = '55555555-5555-4555-8555-555555555555';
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
let inviterStillAdmin = true;
let members: Array<{ team: string; member: string; role: string }> = [];

beforeEach(() => {
  jest.clearAllMocks();
  invite = live();
  globalAdmin = false;
  claimantEmail = 'guest@example.com';
  deleted = false;
  inviterStillAdmin = true;
  members = [];
  mockAuth.mockResolvedValue(ADMIN_OF_TEAM);
  mockCanInvite.mockImplementation(async (teamId: string, who: string) => teamId === TEAM && who === ADMIN_OF_TEAM && inviterStillAdmin);
  mockQuery.mockImplementation(async function (this: unknown, sql: string, ...rest: unknown[]) {
    const t = String(sql);
    const params0 = () => (rest[0] ?? []) as unknown[];
    if (/'team_admin' = ANY\(roles\)/.test(t)) return globalAdmin ? { rows: [{ '?column?': 1 }] } : { rows: [] };
    if (/^\s*SELECT team_id FROM team_invites/i.test(t)) {
      return { rows: invite && !invite.accepted_at && !deleted ? [{ team_id: invite.team_id }] : [] };
    }
    if (/DELETE FROM team_invites/i.test(t)) {
      if (invite && !invite.accepted_at && !deleted) { deleted = true; return { rows: [{ id: invite.id }] }; }
      return { rows: [] };
    }
    if (/FROM team_invites WHERE token = \$1 FOR UPDATE/i.test(t)) {
      if (!invite || deleted) return { rows: [] };
      return { rows: [{ ...invite, live: new Date(invite.expires_at) > new Date() }] };
    }
    if (/JOIN members m ON m.id = ti.invited_by/i.test(t)) {
      return invite && !deleted ? { rows: [{ ...invite, invited_by_name: 'Kelly', invited_by_username: 'kelly', message: null, created_at: past() }] } : { rows: [] };
    }
    if (/INSERT INTO studio_team_members/i.test(t)) {
      members.push({ team: String(params0()[0]), member: String(params0()[1]), role: String(params0()[2]) });
      return { rows: [], rowCount: 1 };
    }
    if (/SELECT role FROM studio_team_members WHERE team_id = \$1 AND member_id = \$2/i.test(t)) {
      const [teamId, who] = params0();
      return { rows: teamId === TEAM && who === ADMIN_OF_TEAM && inviterStillAdmin ? [{ role: 'admin' }] : [] };
    }
    if (/SELECT 1 FROM studio_team_members/i.test(t)) return { rows: members.length ? [{ x: 1 }] : [] };
    if (/UPDATE team_invites SET accepted_at/i.test(t)) {
      if (invite && !deleted && !invite.accepted_at) { invite.accepted_at = new Date().toISOString(); return { rows: [{ id: invite.id }] }; }
      return { rows: [] };
    }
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
  beforeEach(() => { mockAuth.mockResolvedValue(INVITEE); });

  it('after revocation, accept says the invite is not found and grants nothing', async () => {
    mockAuth.mockResolvedValue(ADMIN_OF_TEAM);
    expect((await DELETE(call('DELETE'), params('tok-1'))).status).toBe(200);
    mockAuth.mockResolvedValue(INVITEE);
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(404);
    expect(members).toHaveLength(0);
  });
  it('an expired link is refused (410), with no membership and the invite left unaccepted', async () => {
    invite = live({ expires_at: past() });
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(410);
    expect(members).toHaveLength(0);
    expect(invite.accepted_at).toBeNull();
  });
  it('an already-used link is refused (409)', async () => {
    invite = live({ accepted_at: past() });
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(409);
    expect(members).toHaveLength(0);
  });
});

describe('accepting is one atomic step', () => {
  beforeEach(() => { mockAuth.mockResolvedValue(INVITEE); });

  it('locks the invite row FIRST, in a transaction, before reading anything else', async () => {
    await ACCEPT(call('POST'), params('tok-1'));
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(String(mockQuery.mock.calls[0][0])).toMatch(/FROM team_invites WHERE token = \$1 FOR UPDATE/);
  });
  it('joins the named Co-Lab with the invited role and consumes the invite, together', async () => {
    invite = live({ role: 'admin' });
    const res = await ACCEPT(call('POST'), params('tok-1'));
    expect(res.status).toBe(200);
    expect(members).toEqual([{ team: TEAM, member: INVITEE, role: 'admin' }]);
    expect(invite.accepted_at).not.toBeNull();
    const update = mockQuery.mock.calls.find((c) => /UPDATE team_invites SET accepted_at/i.test(String(c[0])))!;
    expect(String(update[0])).toMatch(/accepted_at IS NULL RETURNING id/);
  });
  it('a double accept: the first succeeds, the second is 409 and adds nothing more', async () => {
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(200);
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(409);
    expect(members).toHaveLength(1);
  });
  it('a concurrent accept that loses the race (invite consumed between lock and update) is 409', async () => {
    // The consuming UPDATE finds no unaccepted row: the whole transaction is refused.
    const original = mockQuery.getMockImplementation()!;
    mockQuery.mockImplementation(async (sql: string, ...rest: unknown[]) => {
      if (/UPDATE team_invites SET accepted_at/i.test(String(sql))) return { rows: [] };
      return original.call(undefined, sql, ...rest);
    });
    const res = await ACCEPT(call('POST'), params('tok-1'));
    expect(res.status).toBe(409);
  });
  it('a removed inviter (no longer owner/admin) can no longer speak for the invite: refused, nothing changes', async () => {
    inviterStillAdmin = false;
    const res = await ACCEPT(call('POST'), params('tok-1'));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/can no longer invite people to this Co-Lab/);
    // Read on the transaction's own connection, not via the pool helper.
    expect(wrote(/SELECT role FROM studio_team_members WHERE team_id = \$1 AND member_id = \$2/)).toBe(true);
    expect(mockCanInvite).not.toHaveBeenCalled();
    expect(members).toHaveLength(0);
    expect(invite!.accepted_at).toBeNull();
  });
  it('a failure after joining rolls back: the error is reported and the invite stays unconsumed', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const original = mockQuery.getMockImplementation()!;
    mockQuery.mockImplementation(async (sql: string, ...rest: unknown[]) => {
      if (/SELECT 1 FROM studio_team_members/i.test(String(sql))) return { rows: [] }; // membership not observed
      return original.call(undefined, sql, ...rest);
    });
    const res = await ACCEPT(call('POST'), params('tok-1'));
    expect(res.status).toBe(500);
    expect(invite!.accepted_at).toBeNull();
  });
});

describe('the token-only register route is closed', () => {
  it('creates no account, no membership and no session, answers 410 with a plain pointer, and does not even read the database', async () => {
    const res = await REGISTER();
    expect(res.status).toBe(410);
    const d = await res.json();
    expect(d.error).toMatch(/Sign in or create your account/i);
    expect(d.reason).toBe('invite_register_closed');
    expect(mockQuery).not.toHaveBeenCalled();
    expect(members).toHaveLength(0);
    expect(res.headers.get('set-cookie')).toBeNull();
  });
});

describe('delivery is not access', () => {
  it('holding a valid link is not enough: accept still requires sign-in', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(401);
    expect(members).toHaveLength(0);
  });
  it('a signed-in member whose email differs from the invite\'s cannot use a forwarded link', async () => {
    mockAuth.mockResolvedValue(INVITEE);
    claimantEmail = 'someone-else@example.com';
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(403);
    expect(members).toHaveLength(0);
    expect(invite!.accepted_at).toBeNull();
  });
  it('an existing account holder joins only by accepting, with the invited role', async () => {
    mockAuth.mockResolvedValue(INVITEE);
    invite = live({ role: 'viewer' });
    expect(members).toHaveLength(0);
    expect((await ACCEPT(call('POST'), params('tok-1'))).status).toBe(200);
    expect(members).toEqual([{ team: TEAM, member: INVITEE, role: 'viewer' }]);
  });
});

describe('the public invite lookup', () => {
  it('returns a masked address only, never the full one, and is not cacheable', async () => {
    const res = await GET(call('GET'), params('tok-1'));
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.maskedEmail).toBe('g***@example.com');
    expect(JSON.stringify(d)).not.toContain('guest@example.com');
    expect('email' in d).toBe(false);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });
  it('an unknown token is 404 and not cacheable', async () => {
    invite = null;
    const res = await GET(call('GET'), params('nope'));
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
