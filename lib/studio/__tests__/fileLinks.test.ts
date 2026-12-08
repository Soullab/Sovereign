/**
 * #1819: studio files link only to this Co-Lab's people and this practitioner's encounters,
 * a file moves only into a Co-Lab its owner belongs to, and the download name is encoded.
 * Handler level, database and storage mocked, fictional ids.
 */
import { NextRequest } from 'next/server';

const MEMBER = 'member-fictional-a';
const PRACT = '11111111-1111-4111-8111-111111111111';
const TEAM = '22222222-2222-4222-8222-222222222222';
const OTHER_TEAM = '33333333-3333-4333-8333-333333333333';
const PERSON_HERE = '44444444-4444-4444-8444-444444444444';
const PERSON_ELSEWHERE = '55555555-5555-4555-8555-555555555555';
const ENC_MINE = '66666666-6666-4666-8666-666666666666';
const ENC_OTHER = '77777777-7777-4777-8777-777777777777';
const FILE = '88888888-8888-4888-8888-888888888888';

jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: async () => MEMBER }));
jest.mock('@/lib/studio/getPractitionerIdForMember', () => ({ getPractitionerIdForMember: async () => PRACT }));
jest.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
jest.mock('@/lib/team/colabTeams', () => ({
  COLAB_TEAM_COOKIE: 'colab_team',
  resolveCurrentTeamId: async () => TEAM,
  canActInTeam: async (_m: string, t: string) => t === TEAM,
}));

const mockWrite = jest.fn(async () => undefined);
jest.mock('fs/promises', () => ({
  writeFile: (...a: unknown[]) => mockWrite(...a),
  mkdir: async () => undefined,
  readFile: async () => Buffer.from('fictional'),
}));
jest.mock('fs', () => ({ existsSync: () => true }));

const storedFile = {
  id: FILE, original_name: 'notes "final"\r\nX-Injected: 1 – résumé.pdf', mime_type: 'application/pdf', size_bytes: 9,
  storage_path: `${PRACT}/${FILE}.pdf`,
};
const mockQuery = jest.fn(async (sql: string, params: unknown[]) => {
  if (/FROM studio_people WHERE id = \$1 AND team_id = \$2/.test(sql)) {
    return { rows: params[0] === PERSON_HERE && params[1] === TEAM ? [{}] : [] };
  }
  if (/FROM encounters WHERE id = \$1 AND practitioner_id = \$2 AND team_id = \$3/.test(sql)) {
    return { rows: params[0] === ENC_MINE && params[1] === PRACT && params[2] === TEAM ? [{}] : [] };
  }
  if (/INSERT INTO practitioner_files/.test(sql)) return { rows: [{ id: params[0], size_bytes: '9' }] };
  if (/SELECT \* FROM practitioner_files/.test(sql)) return { rows: [storedFile] };
  if (/UPDATE practitioner_files/.test(sql)) return { rows: [{ id: FILE, size_bytes: '9' }] };
  return { rows: [] };
});
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: (sql: string, p: unknown[]) => mockQuery(sql, p) },
}));

function upload(fields: Record<string, string>) {
  const fd = new FormData();
  fd.set('file', new File(['fictional'], 'notes.pdf', { type: 'application/pdf' }));
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return new NextRequest('http://localhost/api/studio/files', { method: 'POST', body: fd });
}
const inserts = () => mockQuery.mock.calls.filter(([sql]) => /INSERT INTO practitioner_files/.test(sql));

beforeEach(() => {
  mockQuery.mockClear();
  mockWrite.mockClear();
});

describe('upload links', () => {
  it("refuses a person from another Co-Lab; nothing is written", async () => {
    const { POST } = await import('@/app/api/studio/files/route');
    const res = await POST(upload({ fileScope: 'client', clientId: PERSON_ELSEWHERE }));
    expect(res.status).toBe(400);
    expect(mockWrite).not.toHaveBeenCalled();
    expect(inserts()).toHaveLength(0);
  });

  it("refuses an encounter that is not this practitioner's in this Co-Lab", async () => {
    const { POST } = await import('@/app/api/studio/files/route');
    const res = await POST(upload({ fileScope: 'encounter', encounterId: ENC_OTHER }));
    expect(res.status).toBe(400);
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it('refuses a malformed id without querying', async () => {
    const { POST } = await import('@/app/api/studio/files/route');
    const res = await POST(upload({ fileScope: 'client', clientId: 'not-a-uuid' }));
    expect(res.status).toBe(400);
    expect(inserts()).toHaveLength(0);
  });

  it('accepts a person in this Co-Lab and an own encounter', async () => {
    const { POST } = await import('@/app/api/studio/files/route');
    expect((await POST(upload({ fileScope: 'client', clientId: PERSON_HERE }))).status).toBe(200);
    expect((await POST(upload({ fileScope: 'encounter', encounterId: ENC_MINE }))).status).toBe(200);
    expect(inserts()).toHaveLength(2);
  });
});

describe('moving a file between Co-Labs', () => {
  const patch = (body: unknown) =>
    new NextRequest(`http://localhost/api/studio/files/${FILE}`, {
      method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
    });
  const ctx = { params: Promise.resolve({ fileId: FILE }) };

  it("refuses a Co-Lab the owner doesn't belong to; no update runs", async () => {
    const { PATCH } = await import('@/app/api/studio/files/[fileId]/route');
    const res = await PATCH(patch({ fileScope: 'colab', teamId: OTHER_TEAM }), ctx);
    expect(res.status).toBe(403);
    expect(mockQuery.mock.calls.some(([sql]) => /UPDATE practitioner_files/.test(sql))).toBe(false);
  });

  it("accepts the owner's own Co-Lab", async () => {
    const { PATCH } = await import('@/app/api/studio/files/[fileId]/route');
    const res = await PATCH(patch({ fileScope: 'colab', teamId: TEAM }), ctx);
    expect(res.status).toBe(200);
  });
});

describe('download filename', () => {
  it('encodes the stored name so it cannot change the header', async () => {
    const { GET } = await import('@/app/api/studio/files/[fileId]/route');
    const res = await GET(new NextRequest(`http://localhost/api/studio/files/${FILE}`), {
      params: Promise.resolve({ fileId: FILE }),
    });
    expect(res.status).toBe(200);
    const cd = res.headers.get('content-disposition') ?? '';
    expect(cd).not.toMatch(/[\r\n]/);
    expect(cd).toMatch(/^attachment; filename="[\x20-\x21\x23-\x5b\x5d-\x7e]*"; filename\*=UTF-8''[A-Za-z0-9%._~!$&+,;=:@-]*$/);
    expect(decodeURIComponent(cd.split("UTF-8''")[1])).toBe(storedFile.original_name);
  });
});
