/**
 * Media Studio ownership: every media route scopes by the caller's own practitioner record.
 *
 * Handler level, database mocked, fictional ids. The practitioner id a route queries with must
 * be the signed-in member's active practitioner record, resolved on the server, in every
 * environment. A member with no practitioner record is refused before any query or file work.
 */
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';

const PRACT_A = 'practitioner-fictional-a';
const PRACT_B = 'practitioner-fictional-b';
const MEMBER_A = 'member-fictional-a';
const MEMBER_B = 'member-fictional-b';
const MEMBER_PLAIN = 'member-fictional-not-practitioner';
const PROJECT_A = 'project-fictional-of-a';

let signedIn: string | null = null;
const practitionerOf: Record<string, string> = { [MEMBER_A]: PRACT_A, [MEMBER_B]: PRACT_B };

jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => signedIn,
}));
jest.mock('@/lib/auth/getCurrentPractitioner', () => ({
  getCurrentPractitioner: async () =>
    signedIn && practitionerOf[signedIn]
      ? { memberId: signedIn, practitionerId: practitionerOf[signedIn] }
      : null,
}));

const mockQuery = jest.fn(async (sql: string, params: unknown[]) => {
  if (/FROM media_projects WHERE id = \$1 AND practitioner_id = \$2/.test(sql)) {
    return params[0] === PROJECT_A && params[1] === PRACT_A
      ? { rows: [{ id: PROJECT_A, status: 'ready', media_type: 'audio', ai_processing_allowed: true }] }
      : { rows: [] };
  }
  return { rows: [] };
});
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: (sql: string, params: unknown[]) => mockQuery(sql, params) },
  query: (sql: string, params: unknown[]) => mockQuery(sql, params),
}));

const mockStore = jest.fn();
const mockEnqueue = jest.fn();
jest.mock('@/lib/media/storage', () => ({
  storeFile: (...a: unknown[]) => mockStore(...a),
  validateUploadSize: () => null,
  checkDiskSpace: async () => true,
  ensureProjectDirs: async () => undefined,
}));
jest.mock('@/lib/media/enqueueJobs', () => ({
  enqueueProcessingPipeline: (...a: unknown[]) => mockEnqueue(...a),
}));

const ctx = (projectId = PROJECT_A) => ({ params: Promise.resolve({ projectId }) });
const get = (url: string) => new NextRequest(`http://localhost${url}`);

beforeEach(() => {
  signedIn = null;
  mockQuery.mockClear();
  mockStore.mockClear();
  mockEnqueue.mockClear();
});

describe('resolveMediaOwner', () => {
  it('refuses a request with no signed-in member (401)', async () => {
    const { resolveMediaOwner } = await import('../mediaOwner');
    const owner = await resolveMediaOwner(get('/api/media/projects'));
    expect(owner.ok).toBe(false);
    if (!owner.ok) expect(owner.response.status).toBe(401);
  });

  it('refuses a signed-in member who is not a practitioner (403)', async () => {
    signedIn = MEMBER_PLAIN;
    const { resolveMediaOwner } = await import('../mediaOwner');
    const owner = await resolveMediaOwner(get('/api/media/projects'));
    expect(owner.ok).toBe(false);
    if (!owner.ok) expect(owner.response.status).toBe(403);
  });

  it("returns the caller's own practitioner id", async () => {
    signedIn = MEMBER_B;
    const { resolveMediaOwner } = await import('../mediaOwner');
    const owner = await resolveMediaOwner(get('/api/media/projects'));
    expect(owner).toEqual({ ok: true, memberId: MEMBER_B, practitionerId: PRACT_B });
  });
});

describe('media routes scope by the caller', () => {
  it('upload: a non-practitioner is refused before any query, file write or job', async () => {
    signedIn = MEMBER_PLAIN;
    const { POST } = await import('@/app/api/media/projects/[projectId]/upload/route');
    const res = await POST(
      new NextRequest(`http://localhost/api/media/projects/${PROJECT_A}/upload`, { method: 'POST', body: new FormData() }),
      ctx(),
    );
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockStore).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("upload: another practitioner cannot reach A's project", async () => {
    signedIn = MEMBER_B;
    const { POST } = await import('@/app/api/media/projects/[projectId]/upload/route');
    const res = await POST(
      new NextRequest(`http://localhost/api/media/projects/${PROJECT_A}/upload`, { method: 'POST', body: new FormData() }),
      ctx(),
    );
    expect(res.status).toBe(404);
    expect(mockQuery.mock.calls[0][1]).toEqual([PROJECT_A, PRACT_B]);
    expect(mockStore).not.toHaveBeenCalled();
  });

  it("jobs: B gets 404 on A's project; A gets it", async () => {
    const { GET } = await import('@/app/api/media/projects/[projectId]/jobs/route');
    signedIn = MEMBER_B;
    expect((await GET(get(`/api/media/projects/${PROJECT_A}/jobs`), ctx())).status).toBe(404);
    signedIn = MEMBER_A;
    expect((await GET(get(`/api/media/projects/${PROJECT_A}/jobs`), ctx())).status).toBe(200);
  });

  it("list: the query is scoped to the caller's practitioner", async () => {
    signedIn = MEMBER_B;
    const { GET } = await import('@/app/api/media/projects/route');
    await GET(get('/api/media/projects'));
    const listCall = mockQuery.mock.calls.find(([sql]) => /FROM media_projects/.test(sql));
    expect(listCall?.[1]?.[0]).toBe(PRACT_B);
    expect(mockQuery.mock.calls.flatMap(([, p]) => p as unknown[])).not.toContain(PRACT_A);
  });
});

describe('source pins over every media route', () => {
  const root = path.join(process.cwd(), 'app/api/media');
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && e.name !== '__tests__') walk(p);
      else if (e.name === 'route.ts') files.push(p);
    }
  };
  walk(root);
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('finds the media routes', () => {
    expect(files.length).toBeGreaterThanOrEqual(12);
  });

  it.each(files.map((f) => [path.relative(process.cwd(), f), f]))(
    '%s resolves the owner in every handler and has no fixed identity',
    (_rel, f) => {
      const src = strip(fs.readFileSync(f, 'utf8'));
      expect(src).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      expect(src).not.toMatch(/NODE_ENV/);
      const handlers = src.split(/export async function (?=GET|POST|PATCH|PUT|DELETE)/).slice(1);
      expect(handlers.length).toBeGreaterThan(0);
      for (const h of handlers) {
        expect(h).toMatch(/const owner = await resolveMediaOwner\(request\);\s*if \(!owner\.ok\) return owner\.response;/);
        const ownerAt = h.indexOf('resolveMediaOwner(');
        const firstQuery = h.indexOf('db.query(');
        if (firstQuery >= 0) expect(ownerAt).toBeLessThan(firstQuery);
      }
    },
  );
});
