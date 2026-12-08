/**
 * Team Library admin surface (WU-1, Soullab/Sovereign#2422).
 * - 404 for everyone while TEAM_LIBRARY_ENABLED is not '1'.
 * - Founder imports and sets authority; admin support reads only (WU-2, founder ruling
 *   2026-12-05). Individually signed in; the shared admin password is refused.
 * - Authority changes go through checkAuthorityChange and are attributed.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

type Auth = { authed: boolean; via?: 'member' | 'password' | null; role?: string; memberId?: string };
const mockCheck = jest.fn<(...a: unknown[]) => Promise<Auth>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  ALL_ADMIN_ROLES: ['founder', 'cto', 'practitioner_admin', 'operations', 'tester'],
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const mockList = jest.fn<() => Promise<unknown[]>>();
const mockGet = jest.fn<(id: string) => Promise<unknown>>();
const mockSummary = jest.fn<(id: string) => Promise<{ id: string; authority_state: string } | null>>();
const mockApply = jest.fn<(p: unknown) => Promise<string>>();
const mockLog = jest.fn<(...a: unknown[]) => Promise<void>>();
const mockPassages = jest.fn<(id: string) => Promise<unknown[]>>();
jest.mock('@/lib/teamLibrary/store', () => ({
  __esModule: true,
  listSources: () => mockList(),
  getSource: (id: string) => mockGet(id),
  getSourcePassages: (id: string) => mockPassages(id),
  forReader: (row: Record<string, unknown>) => {
    const { storage_key: _s, ...rest } = row;
    void _s;
    return rest;
  },
  getSourceSummary: (id: string) => mockSummary(id),
  applyAuthorityChange: (p: unknown) => mockApply(p),
  logEvent: (...a: unknown[]) => mockLog(...a),
}));

const mockContributable = jest.fn<(memberId: string) => Promise<string[]>>();
const mockCollectionExists = jest.fn<(id: string) => Promise<boolean>>();
jest.mock('@/lib/teamLibrary/collections', () => ({
  __esModule: true,
  contributableCollectionIds: (memberId: string) => mockContributable(memberId),
  collectionExists: (id: string) => mockCollectionExists(id),
}));

const mockIngest = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/teamLibrary/ingest', () => ({
  __esModule: true,
  MAX_IMPORT_BYTES: 50 * 1024 * 1024,
  ingestDocument: (...a: unknown[]) => mockIngest(...a),
}));

import { GET as LIST, POST } from '../team-library/route';
import { GET as DETAIL, PATCH } from '../team-library/[sourceId]/route';

const BASE = 'http://localhost/api/admin/team-library';
const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const ctx = (sourceId: string) => ({ params: Promise.resolve({ sourceId }) });

const FOUNDER: Auth = { authed: true, via: 'member', role: 'founder', memberId: 'm-founder' };
const PASSWORD: Auth = { authed: true, via: 'password', role: 'founder' };

function upload(name = 'notes.txt', body = 'hello') {
  const form = new FormData();
  form.set('file', new File([body], name, { type: 'text/plain' }));
  return new NextRequest(BASE, { method: 'POST', body: form });
}
const patch = (body: unknown) =>
  new NextRequest(`${BASE}/${A}`, { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  process.env.TEAM_LIBRARY_ENABLED = '1';
  for (const m of [mockCheck, mockList, mockGet, mockSummary, mockApply, mockLog, mockIngest, mockPassages, mockContributable, mockCollectionExists]) m.mockReset();
  mockContributable.mockResolvedValue([]);
  mockCollectionExists.mockResolvedValue(true);
  mockList.mockResolvedValue([]);
  mockLog.mockResolvedValue(undefined);
  mockPassages.mockResolvedValue([]);
});
afterEach(() => {
  delete process.env.TEAM_LIBRARY_ENABLED;
});

describe('flag', () => {
  it.each(['', '0', 'true'])('answers 404 on every route when TEAM_LIBRARY_ENABLED=%j, before any auth check', async (value) => {
    process.env.TEAM_LIBRARY_ENABLED = value;
    mockCheck.mockResolvedValue(FOUNDER);
    expect((await LIST(new NextRequest(BASE))).status).toBe(404);
    expect((await POST(upload())).status).toBe(404);
    expect((await DETAIL(new NextRequest(`${BASE}/${A}`), ctx(A))).status).toBe(404);
    expect((await PATCH(patch({ authority_state: 'working' }), ctx(A))).status).toBe(404);
    expect(mockCheck).not.toHaveBeenCalled();
  });
});

describe('access', () => {
  it('authenticates against every admin role plus admin support, so the decision is made here', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    await LIST(new NextRequest(BASE));
    expect(mockCheck.mock.calls[0][1]).toEqual(['founder', 'cto', 'practitioner_admin', 'operations', 'tester', 'admin_support']);
  });

  it('returns 401 (no-store) when no admin is signed in', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    const res = await LIST(new NextRequest(BASE));
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await POST(upload())).status).toBe(401);
    expect((await PATCH(patch({ authority_state: 'working' }), ctx(A))).status).toBe(401);
  });

  it('refuses the shared admin password with 403, even though it carries founder', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    for (const res of [
      await LIST(new NextRequest(BASE)),
      await POST(upload()),
      await DETAIL(new NextRequest(`${BASE}/${A}`), ctx(A)),
      await PATCH(patch({ authority_state: 'working' }), ctx(A)),
    ]) expect(res.status).toBe(403);
    expect(mockIngest).not.toHaveBeenCalled();
    expect(mockApply).not.toHaveBeenCalled();
  });

  it.each(['cto', 'operations', 'practitioner_admin', 'tester'])('answers 403 to a signed-in %s, on every handler', async (role) => {
    mockCheck.mockResolvedValue({ authed: true, via: 'member', role, memberId: 'm-other' });
    for (const res of [
      await LIST(new NextRequest(BASE)),
      await POST(upload()),
      await DETAIL(new NextRequest(`${BASE}/${A}`), ctx(A)),
      await PATCH(patch({ authority_state: 'working' }), ctx(A)),
    ]) expect(res.status).toBe(403);
    expect(mockIngest).not.toHaveBeenCalled();
    expect(mockList).not.toHaveBeenCalled();
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('marks every response no-store', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    const res = await LIST(new NextRequest(BASE));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('admin support reads, and only reads (founder ruling 2026-12-05, "Yes, read-only")', () => {
  const SUPPORT: Auth = { authed: true, via: 'member', role: 'admin_support', memberId: 'm-support' };
  const ROW = { id: A, title: 'Part I', storage_key: 'ab/abcdef', checksum: 'c', authority_state: 'foundational', chunk_count: 2 };
  beforeEach(() => mockCheck.mockResolvedValue(SUPPORT));

  it('lists sources without their storage location, and is told it cannot import', async () => {
    mockList.mockResolvedValue([ROW]);
    const res = await LIST(new NextRequest(BASE));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { sources: Record<string, unknown>[]; canImport: boolean };
    expect(body.canImport).toBe(false);
    expect(body.sources[0]).toMatchObject({ id: A, title: 'Part I', authority_state: 'foundational' });
    expect(body.sources[0]).not.toHaveProperty('storage_key');
  });

  it('reads a source and its text in order, and the read is recorded under their own name', async () => {
    mockGet.mockResolvedValue(ROW);
    mockPassages.mockResolvedValue([{ index: 0, anchor: null, content: 'One' }, { index: 1, anchor: 'p. 2', content: 'Two' }]);
    const res = await DETAIL(new NextRequest(`${BASE}/${A}`), ctx(A));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { source: Record<string, unknown>; passages: { content: string }[] };
    expect(body.passages.map((p) => p.content)).toEqual(['One', 'Two']);
    expect(body.source).not.toHaveProperty('storage_key');
    expect(mockLog).toHaveBeenCalledWith('m-support', 'read', A);
  });

  it('cannot import', async () => {
    const res = await POST(upload());
    expect(res.status).toBe(403);
    expect(mockIngest).not.toHaveBeenCalled();
  });

  it.each(['working', 'exploratory', 'historical', 'foundational'])('cannot set authority, not even to %s', async (state) => {
    const res = await PATCH(patch({ authority_state: state }), ctx(A));
    expect(res.status).toBe(403);
    expect(mockSummary).not.toHaveBeenCalled();
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('the shared password still cannot read, even as founder', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    expect((await DETAIL(new NextRequest(`${BASE}/${A}`), ctx(A))).status).toBe(403);
    expect(mockPassages).not.toHaveBeenCalled();
  });
});

describe('import', () => {
  beforeEach(() => mockCheck.mockResolvedValue(FOUNDER));

  it('imports with the signed-in founder as uploader', async () => {
    mockIngest.mockResolvedValue({ status: 'imported', sourceId: A, checksum: 'c', extraction: 'extracted', chunks: 1, embedded: 1, notice: null });
    const res = await POST(upload('notes.txt', 'hello'));
    expect(res.status).toBe(201);
    const arg = mockIngest.mock.calls[0][0] as { filename: string; memberId: string; buffer: Buffer };
    expect(arg).toMatchObject({ filename: 'notes.txt', memberId: 'm-founder' });
    expect(arg.buffer.toString()).toBe('hello');
  });

  it('answers 409 for an exact duplicate', async () => {
    mockIngest.mockResolvedValue({ status: 'duplicate', sourceId: A, checksum: 'c', existingTitle: 'notes' });
    expect((await POST(upload())).status).toBe(409);
  });

  it('answers 400 without a file field', async () => {
    const res = await POST(new NextRequest(BASE, { method: 'POST', body: new FormData() }));
    expect(res.status).toBe(400);
  });
});

describe('detail', () => {
  beforeEach(() => mockCheck.mockResolvedValue(FOUNDER));

  it('records a read event', async () => {
    mockGet.mockResolvedValue({ id: A, chunk_count: 2 });
    const res = await DETAIL(new NextRequest(`${BASE}/${A}`), ctx(A));
    expect(res.status).toBe(200);
    expect(mockLog).toHaveBeenCalledWith('m-founder', 'read', A);
  });

  it('returns the text to the founder too', async () => {
    mockGet.mockResolvedValue({ id: A, chunk_count: 1, storage_key: 'k' });
    mockPassages.mockResolvedValue([{ index: 0, anchor: null, content: 'One' }]);
    const body = (await (await DETAIL(new NextRequest(`${BASE}/${A}`), ctx(A))).json()) as { source: Record<string, unknown>; passages: unknown[] };
    expect(body.passages).toHaveLength(1);
    expect(body.source.storage_key).toBe('k');
  });

  it('answers 404 for a malformed id without touching the store', async () => {
    expect((await DETAIL(new NextRequest(`${BASE}/x`), ctx('../etc'))).status).toBe(404);
    expect(mockGet).not.toHaveBeenCalled();
  });
});

describe('authority', () => {
  beforeEach(() => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockSummary.mockImplementation(async (id) => ({ id, authority_state: id === A ? 'current' : 'current' }));
    mockApply.mockResolvedValue('applied');
    mockGet.mockResolvedValue({ id: A });
  });

  it('applies a valid change attributed to the founder', async () => {
    const res = await PATCH(patch({ authority_state: 'superseded', superseded_by_id: B }), ctx(A));
    expect(res.status).toBe(200);
    expect(mockApply).toHaveBeenCalledWith({ sourceId: A, state: 'superseded', supersededById: B, memberId: 'm-founder' });
  });

  it('refuses superseded without a successor', async () => {
    const res = await PATCH(patch({ authority_state: 'superseded' }), ctx(A));
    expect(res.status).toBe(422);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('answers 400 to a JSON null or array body', async () => {
    expect((await PATCH(patch(null), ctx(A))).status).toBe(400);
    expect((await PATCH(patch([]), ctx(A))).status).toBe(400);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('refuses an unknown state', async () => {
    expect((await PATCH(patch({ authority_state: 'canonical' }), ctx(A))).status).toBe(422);
  });

  it('answers 409 when the successor changed under the lock', async () => {
    mockApply.mockResolvedValue('successor_changed');
    expect((await PATCH(patch({ authority_state: 'superseded', superseded_by_id: B }), ctx(A))).status).toBe(409);
  });

  it('answers 404 for a missing source', async () => {
    mockSummary.mockResolvedValue(null);
    expect((await PATCH(patch({ authority_state: 'working' }), ctx(A))).status).toBe(404);
  });
});
