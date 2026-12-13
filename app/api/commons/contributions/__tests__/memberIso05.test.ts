/**
 * MEMBER-ISO-05 — every Commons contributions handler acts for the verified member only.
 * Before, each took memberId / curatorId from the body or query string, so a caller could
 * create as anyone, edit or delete another's draft, read another's offerings and
 * orientation, and act as a curator. Unpublished contributions were readable by id.
 * Invented members only; the database is a mock that records every parameter.
 */
import { NextRequest } from 'next/server';

const A = '00000000-0000-4000-8000-0000000000a5'; // verified caller
const B = '00000000-0000-4000-8000-0000000000b5'; // named by the caller, never verified

let verified: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => verified,
  getMemberIdClaim: () => null,
}));

let owner = A;
let level = 5;
let contributionStatus = 'draft';
const calls: Array<{ sql: string; params: unknown[] }> = [];
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (/contribution_levels/.test(sql) && !/FROM commons_contributions/.test(sql)) {
      return { rows: [{ level, member_id: params[0], orientation_completed: true, accepted_count: 0 }] };
    }
    if (/FROM members/.test(sql)) return { rows: [{ preferred_name: 'Fictional', name: 'F' }] };
    if (/COUNT\(\*\)/.test(sql)) return { rows: [{ total: '0', count: '0' }] };
    if (/FROM commons_contributions/.test(sql)) {
      const row: Record<string, unknown> = { id: 'c1', status: contributionStatus, created_by: owner, title: 't', type: 'practice', author_name: 'Fictional' };
      if (/m\.id as author_id/.test(sql)) row.author_id = owner;
      return { rows: [row] };
    }
    return { rows: [{ id: 'c1', status: 'draft', member_id: params[0] }] };
  }),
}));

beforeEach(() => {
  verified = null; owner = A; level = 5; contributionStatus = 'draft'; calls.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const params = { params: Promise.resolve({ id: 'c1' }) } as any;
const req = (path: string, method = 'GET', body?: unknown) =>
  new NextRequest(`https://soullab.life/api/commons/contributions${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const sawB = () => calls.some((c) => c.params.includes(B));
const sawA = () => calls.some((c) => c.params.includes(A));
const wrote = () => calls.some((c) => /INSERT|UPDATE|DELETE/i.test(c.sql));

const cases: Array<[string, () => Promise<Response>]> = [
  ['create', async () => (await import('../route')).POST(req('', 'POST',
    { memberId: B, type: 'practice', title: 't', content: 'c' }))],
  ['edit', async () => (await import('../[id]/route')).PUT(req('/c1', 'PUT', { memberId: B, title: 't2' }), params)],
  ['delete', async () => (await import('../[id]/route')).DELETE(req(`/c1?memberId=${B}`, 'DELETE'), params)],
  ['my offerings', async () => (await import('../my-offerings/route')).GET(req(`/my-offerings?memberId=${B}`))],
  ['orientation read', async () => (await import('../orientation/route')).GET(req(`/orientation?memberId=${B}`))],
  ['orientation complete', async () => (await import('../orientation/route')).POST(req('/orientation', 'POST', { memberId: B }))],
  ['review queue', async () => (await import('../review-queue/route')).GET(req(`/review-queue?curatorId=${B}`))],
  ['review action', async () => (await import('../[id]/review/route')).POST(
    req('/c1/review', 'POST', { curatorId: B, action: 'approve' }), params)],
];

describe.each(cases)('%s', (_name, call) => {
  it('no session: 401, nothing written, the named member never queried', async () => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(wrote()).toBe(false);
    expect(sawB()).toBe(false);
  });
  it('verified member: acts as themselves, never as the member they named', async () => {
    verified = A;
    await call();
    expect(sawB()).toBe(false);
    expect(sawA() || wrote()).toBe(true);
  });
});

describe("another member's draft", () => {
  const edit = async () => (await import('../[id]/route')).PUT(req('/c1', 'PUT', { memberId: B, title: 't2' }), params);
  const del = async () => (await import('../[id]/route')).DELETE(req(`/c1?memberId=${B}`, 'DELETE'), params);
  it.each([['edit', edit], ['delete', del]])('%s is refused and nothing is written, even naming the owner', async (_n, call) => {
    owner = B; verified = A;
    const res = await call();
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(wrote()).toBe(false);
  });
});

describe('single contribution view', () => {
  const view = async () => (await import('../[id]/route')).GET(req('/c1'), params);
  it("another member's draft is not found", async () => {
    owner = B; verified = A;
    expect((await view()).status).toBe(404);
  });
  it('a draft with no session is not found', async () => {
    expect((await view()).status).toBe(404);
  });
  it('the author sees their own draft', async () => {
    verified = A;
    expect((await view()).status).toBe(200);
  });
  it('a published contribution is public', async () => {
    contributionStatus = 'published'; owner = B;
    expect((await view()).status).toBe(200);
  });
});

describe('curator authority comes from the verified member', () => {
  it('a verified non-curator is refused the queue and the review action, naming a curator', async () => {
    verified = A; level = 0;
    const q = await (await import('../review-queue/route')).GET(req(`/review-queue?curatorId=${B}`));
    expect(q.status).toBe(403);
    contributionStatus = 'submitted';
    const r = await (await import('../[id]/review/route')).POST(
      req('/c1/review', 'POST', { curatorId: B, action: 'approve' }), params);
    expect(r.status).toBe(403);
    expect(wrote()).toBe(false);
  });
  it('an approval records the verified curator, never the one named in the body', async () => {
    verified = A; owner = B; contributionStatus = 'submitted';
    await (await import('../[id]/review/route')).POST(
      req('/c1/review', 'POST', { curatorId: B, action: 'approve' }), params);
    const update = calls.find((c) => /UPDATE commons_contributions/i.test(c.sql));
    expect(update).toBeDefined();
    expect(update!.params).toContain(A);
  });
});

it('the review queue shows curators the author name, never the member id', async () => {
  verified = A; owner = B; contributionStatus = 'submitted';
  const res = await (await import('../review-queue/route')).GET(req('/review-queue'));
  expect(res.status).toBe(200);
  const text = JSON.stringify(await res.json());
  expect(text).toContain('Fictional');
  expect(text).not.toContain(B);
});
