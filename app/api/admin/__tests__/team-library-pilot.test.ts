/**
 * Team Library pilot routes (MKA-10; founder rulings F-A/F-B/F-C, D1, D2 — 2026-12-07).
 * Fictional cast: Founder-F, Wren and Ivo (named contributors), Pia (admin_support reader,
 * not a contributor), Rex (contributor removed mid-run), Mel (member, no admin role).
 */
import { beforeEach, afterEach, describe, expect, it, jest } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

type Auth = { authed: boolean; via?: 'member' | 'password' | null; role?: string; memberId?: string };
const mockCheck = jest.fn<(...a: unknown[]) => Promise<Auth>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  ALL_ADMIN_ROLES: ['founder', 'cto', 'practitioner_admin', 'operations', 'tester'],
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const mockWithdraw = jest.fn<(p: unknown) => Promise<unknown>>();
const mockRemove = jest.fn<(k: string) => Promise<void>>();
const mockLedger = jest.fn<(id: string, key: string | null) => Promise<Record<string, number>>>();
const mockLog = jest.fn<(...a: unknown[]) => Promise<void>>();
jest.mock('@/lib/teamLibrary/store', () => ({
  __esModule: true,
  listSources: async () => [],
  forReader: (r: unknown) => r,
  getSource: async () => null,
  getSourcePassages: async () => [],
  getSourceSummary: async () => null,
  applyAuthorityChange: async () => 'applied',
  clearInjection: async () => true,
  withdrawSource: (p: unknown) => mockWithdraw(p),
  removeOriginal: (k: string) => mockRemove(k),
  liveDerivatives: (id: string, key: string | null) => mockLedger(id, key),
  logEvent: (...a: unknown[]) => mockLog(...a),
}));

const mockContributable = jest.fn<(memberId: string) => Promise<string[]>>();
const mockAddContributor = jest.fn<(...a: unknown[]) => Promise<string>>();
const mockSetScope = jest.fn<(...a: unknown[]) => Promise<boolean>>();
jest.mock('@/lib/teamLibrary/collections', () => ({
  __esModule: true,
  CONTRIBUTOR_ROLE: 'admin_support',
  contributableCollectionIds: (memberId: string) => mockContributable(memberId),
  collectionExists: async () => true,
  listCollections: async () => [],
  createCollection: async () => ({ id: 'x' }),
  addContributor: (...a: unknown[]) => mockAddContributor(...a),
  removeContributor: async () => true,
  setMaiaReadable: async () => true,
  setReaderScope: (...a: unknown[]) => mockSetScope(...a),
}));

const mockIngest = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/teamLibrary/ingest', () => ({
  __esModule: true,
  MAX_IMPORT_BYTES: 25 * 1024 * 1024,
  ingestDocument: (...a: unknown[]) => mockIngest(...a),
  localEmbed: async () => [],
}));

const mockSearch = jest.fn<(p: unknown) => Promise<unknown[]>>();
jest.mock('@/lib/teamLibrary/search', () => ({
  __esModule: true,
  MAX_QUERY_CHARS: 500,
  searchPassages: (p: unknown) => mockSearch(p),
}));
const mockSuggestions = jest.fn<() => Promise<unknown[]>>();
jest.mock('@/lib/teamLibrary/suggestions', () => ({ __esModule: true, listSuggestions: () => mockSuggestions() }));
jest.mock('@/lib/db/postgres', () => ({ __esModule: true, query: async () => ({ rows: [] }), transaction: jest.fn() }));

import { POST as UPLOAD } from '../team-library/route';
import { DELETE as WITHDRAW } from '../team-library/[sourceId]/route';
import { GET as SEARCH } from '../team-library/search/route';
import { GET as SUGGESTIONS } from '../team-library/suggestions/route';
import { POST as COLLECTIONS } from '../team-library/collections/route';

const BASE = 'http://localhost/api/admin/team-library';
const C = 'c0000000-0000-0000-0000-000000000001';
const OTHER = 'c0000000-0000-0000-0000-000000000002';
const SRC = '51111111-1111-1111-1111-111111111111';
const who = (memberId: string, role: string): Auth => ({ authed: true, via: 'member', role, memberId });
const FOUNDER = who('m-founder', 'founder');
const WREN = who('m-wren', 'admin_support');
const PIA = who('m-pia', 'admin_support');
const MEL = who('m-mel', 'tester');

function upload(fields: Record<string, string> = {}, name = 'brief.docx') {
  const form = new FormData();
  form.set('file', new File(['synthetic'], name));
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return new NextRequest(BASE, { method: 'POST', body: form });
}
const ctx = (sourceId: string) => ({ params: Promise.resolve({ sourceId }) });
const CLEAN = { source_rows: 0, passages: 0, embeddings: 0, collection_placements: 0, stored_file: 0 };

beforeEach(() => {
  process.env.TEAM_LIBRARY_ENABLED = '1';
  for (const m of [mockCheck, mockWithdraw, mockRemove, mockLedger, mockLog, mockContributable, mockAddContributor, mockIngest, mockSearch, mockSuggestions]) m.mockReset();
  mockContributable.mockImplementation(async (id) => (id === 'm-wren' ? [C] : []));
  mockIngest.mockResolvedValue({ status: 'imported', sourceId: SRC, checksum: 'a'.repeat(64), extraction: 'extracted', chunks: 1, embedded: 1, notice: null });
  mockLog.mockResolvedValue(undefined);
  mockRemove.mockResolvedValue(undefined);
  mockLedger.mockResolvedValue(CLEAN);
});
afterEach(() => { delete process.env.TEAM_LIBRARY_ENABLED; });

describe('F-A: contribution by named people only', () => {
  it('lets a named contributor add into their collection, attributed from the session (TL-01)', async () => {
    mockCheck.mockResolvedValue(WREN);
    const res = await UPLOAD(upload({ collectionId: C, description: 'warm brief' }));
    expect(res.status).toBe(201);
    expect(mockIngest).toHaveBeenCalledWith(expect.objectContaining({
      memberId: 'm-wren', collectionId: C, eventAction: 'contribute', description: 'warm brief',
    }));
  });

  it('ignores identity fields in the form (TL-11)', async () => {
    mockCheck.mockResolvedValue(WREN);
    await UPLOAD(upload({ collectionId: C, memberId: 'm-founder', uploaded_by: 'm-founder' }));
    expect(mockIngest).toHaveBeenCalledWith(expect.objectContaining({ memberId: 'm-wren' }));
  });

  it.each([
    ['a reader who is not named (Pia, TL-02)', PIA, { collectionId: C }],
    ['a contributor with no collection given', WREN, {}],
    ['a contributor into a collection that does not name them', WREN, { collectionId: OTHER }],
    ['a contributor given a malformed collection id', WREN, { collectionId: 'not-a-uuid' }],
  ])('refuses %s', async (_l, auth, fields) => {
    mockCheck.mockResolvedValue(auth);
    const res = await UPLOAD(upload(fields as Record<string, string>));
    expect(res.status).toBe(403);
    expect(mockIngest).not.toHaveBeenCalled();
  });

  it('refuses a contributor removed mid-run on their very next request (Rex, TL-06)', async () => {
    mockCheck.mockResolvedValue(who('m-rex', 'admin_support'));
    mockContributable.mockResolvedValueOnce([C]).mockResolvedValueOnce([]);
    expect((await UPLOAD(upload({ collectionId: C }))).status).toBe(201);
    expect((await UPLOAD(upload({ collectionId: C }))).status).toBe(403);
  });

  it('refuses someone without a Team Library role, and the shared password', async () => {
    mockCheck.mockResolvedValue(MEL);
    expect((await UPLOAD(upload({ collectionId: C }))).status).toBe(403);
    mockCheck.mockResolvedValue({ authed: true, via: 'password', role: 'founder' });
    expect((await UPLOAD(upload({ collectionId: C }))).status).toBe(403);
    expect(mockIngest).not.toHaveBeenCalled();
  });

  it('lets the founder import with or without a collection, as an import', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    expect((await UPLOAD(upload())).status).toBe(201);
    expect(mockIngest).toHaveBeenLastCalledWith(expect.objectContaining({ eventAction: 'import', collectionId: null }));
  });

  it('passes a refusal through in plain words (TL-12)', async () => {
    mockCheck.mockResolvedValue(WREN);
    mockIngest.mockResolvedValue({ status: 'rejected', reason: 'type', message: 'This file’s contents do not match its name, so it was not accepted.' });
    const res = await UPLOAD(upload({ collectionId: C }, 'hero.png'));
    expect(res.status).toBe(415);
    expect(((await res.json()) as { error: string }).error).toMatch(/do not match/);
  });
});

describe('withdrawal (TL-05)', () => {
  it('withdraws a contributor\'s own item and reports a clean ledger', async () => {
    mockCheck.mockResolvedValue(WREN);
    mockWithdraw.mockResolvedValue({ status: 'withdrawn', storageKey: 'aa/aaa', checksum: 'a' });
    const res = await WITHDRAW(new NextRequest(`${BASE}/${SRC}`, { method: 'DELETE' }), ctx(SRC));
    expect(res.status).toBe(200);
    expect(mockWithdraw).toHaveBeenCalledWith({ sourceId: SRC, memberId: 'm-wren', isFounder: false });
    expect(mockRemove).toHaveBeenCalledWith('aa/aaa');
    expect(await res.json()).toEqual({ status: 'withdrawn', remaining: CLEAN });
  });

  it('refuses someone else\'s item, and a recorded newer version', async () => {
    mockCheck.mockResolvedValue(PIA);
    mockWithdraw.mockResolvedValue({ status: 'not_owner' });
    expect((await WITHDRAW(new NextRequest(`${BASE}/${SRC}`, { method: 'DELETE' }), ctx(SRC))).status).toBe(403);
    mockWithdraw.mockResolvedValue({ status: 'is_successor', supersedes: ['x'] });
    expect((await WITHDRAW(new NextRequest(`${BASE}/${SRC}`, { method: 'DELETE' }), ctx(SRC))).status).toBe(409);
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('says so loudly if anything remains after withdrawal', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockWithdraw.mockResolvedValue({ status: 'withdrawn', storageKey: 'aa/aaa', checksum: 'a' });
    mockLedger.mockResolvedValue({ ...CLEAN, stored_file: 1 });
    const res = await WITHDRAW(new NextRequest(`${BASE}/${SRC}`, { method: 'DELETE' }), ctx(SRC));
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ status: 'incomplete' });
  });
});

describe('search, suggestions and collections', () => {
  it('lets readers search, and records which sources surfaced but not the query', async () => {
    mockCheck.mockResolvedValue(PIA);
    mockSearch.mockResolvedValue([{ source_id: SRC, title: 'Plan', kind: 'document', contributor_name: 'Ivo', authority_state: 'working', chunk_index: 0, anchor: null, content: 'launch date: March', score: 1 }]);
    const res = await SEARCH(new NextRequest(`${BASE}/search?q=launch%20date`));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { hits: Array<{ passage: number }> }).hits[0].passage).toBe(1);
    expect(mockLog).toHaveBeenCalledWith('m-pia', 'search', null, { results: 1, source_ids: [SRC] });
    expect(JSON.stringify(mockLog.mock.calls)).not.toContain('launch date');
  });

  it('shows Jeeves suggestions to the founder only', async () => {
    mockSuggestions.mockResolvedValue([]);
    mockCheck.mockResolvedValue(WREN);
    expect((await SUGGESTIONS(new NextRequest(`${BASE}/suggestions`))).status).toBe(403);
    mockCheck.mockResolvedValue(FOUNDER);
    expect((await SUGGESTIONS(new NextRequest(`${BASE}/suggestions`))).status).toBe(200);
  });

  it('lets only the founder name contributors, and only admin_support holders', async () => {
    const body = JSON.stringify({ action: 'add_contributor', collectionId: C, memberId: '00000000-0000-0000-0000-00000000000a' });
    mockCheck.mockResolvedValue(WREN);
    expect((await COLLECTIONS(new NextRequest(`${BASE}/collections`, { method: 'POST', body }))).status).toBe(403);
    mockCheck.mockResolvedValue(FOUNDER);
    mockAddContributor.mockResolvedValue('not_admin_support');
    expect((await COLLECTIONS(new NextRequest(`${BASE}/collections`, { method: 'POST', body }))).status).toBe(422);
  });

  it('lets only the founder share a collection with the team (B6), with a valid scope', async () => {
    const send = (scope: unknown) => COLLECTIONS(new NextRequest(`${BASE}/collections`, {
      method: 'POST', body: JSON.stringify({ action: 'set_reader_scope', collectionId: C, scope }),
    }));
    mockSetScope.mockResolvedValue(true);
    mockCheck.mockResolvedValue(WREN);
    expect((await send('team')).status).toBe(403);
    expect(mockSetScope).not.toHaveBeenCalled();
    mockCheck.mockResolvedValue(FOUNDER);
    expect((await send('everyone')).status).toBe(422);
    expect(mockSetScope).not.toHaveBeenCalled();
    expect((await send('team')).status).toBe(200);
    expect(mockSetScope).toHaveBeenCalledWith(C, 'team', 'm-founder');
    mockSetScope.mockResolvedValue(false);
    expect((await send('founder')).status).toBe(404);
  });

  it('does not exist for anyone while the flag is off', async () => {
    process.env.TEAM_LIBRARY_ENABLED = '0';
    mockCheck.mockResolvedValue(FOUNDER);
    expect((await SEARCH(new NextRequest(`${BASE}/search?q=x`))).status).toBe(404);
    expect((await SUGGESTIONS(new NextRequest(`${BASE}/suggestions`))).status).toBe(404);
    expect((await WITHDRAW(new NextRequest(`${BASE}/${SRC}`, { method: 'DELETE' }), ctx(SRC))).status).toBe(404);
    expect((await COLLECTIONS(new NextRequest(`${BASE}/collections`, { method: 'POST', body: '{}' }))).status).toBe(404);
    expect(mockCheck).not.toHaveBeenCalled();
  });
});
