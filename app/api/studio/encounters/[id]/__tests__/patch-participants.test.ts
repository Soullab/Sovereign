/**
 * PATCH /api/studio/encounters/[id] — participant list (fix unit F4, 2026-12-05).
 *
 * Before this fix every PATCH carrying `participants` deleted all participant
 * rows and re-inserted them. Consent events, stop bindings and media streams
 * cascade from the participant row, so an unchanged list destroyed every
 * participant's consent and stop record.
 *
 * These tests pin: an unchanged list touches nothing; rows are matched and
 * kept; removal of a participant with a consent/stop/stream record is refused
 * with 409 and nothing else is written; no blanket delete is ever issued.
 *
 * The DB is mocked. `transaction` runs the callback against a scripted client
 * and discards the recorded writes if the callback throws, which is what the
 * real helper's ROLLBACK does. Cascade behaviour itself is Postgres's and is
 * not exercised here.
 */
import { NextRequest } from 'next/server';

const ENC = 'e0000000-0000-4000-8000-000000000001';
const PRACT = 'b0000000-0000-4000-8000-000000000001';
const P1 = 'd0000000-0000-4000-8000-000000000001';
const P2 = 'd0000000-0000-4000-8000-000000000002';
const MEMBER = 'a0000000-0000-4000-8000-000000000001';

type Call = { sql: string; params: unknown[] };

let existing: Array<Record<string, unknown>>;
let heldIds: string[];
let committed: Call[];
let rolledBack: boolean;

const mockGetCurrentPractitioner = jest.fn();
const mockDbQuery = jest.fn();

jest.mock('@/lib/auth/getCurrentPractitioner', () => ({
  getCurrentPractitioner: (...a: unknown[]) => mockGetCurrentPractitioner(...a),
}));
jest.mock('@/lib/security/phiAccessors/encounterTranscripts', () => ({
  decryptTranscriptRow: jest.fn(),
  decryptTurnRows: jest.fn(),
  decryptMomentRow: jest.fn(),
  decryptReflectionRow: jest.fn(),
}));
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: (...a: unknown[]) => mockDbQuery(...a) },
  transaction: async (cb: (tx: { query: (sql: string, params?: unknown[]) => Promise<unknown> }) => Promise<unknown>) => {
    const writes: Call[] = [];
    const tx = {
      query: async (sql: string, params: unknown[] = []) => {
        if (/FROM encounter_participants\s+WHERE encounter_id = \$1\s+ORDER BY/.test(sql)) {
          return { rows: existing };
        }
        if (/encounter_consent_events/.test(sql)) {
          const asked = params[1] as string[];
          return { rows: heldIds.filter((i) => asked.includes(i)).map((id) => ({ id })) };
        }
        writes.push({ sql, params });
        return { rows: [] };
      },
    };
    try {
      const out = await cb(tx);
      committed.push(...writes);
      return out;
    } catch (e) {
      rolledBack = true;
      throw e;
    }
  },
}));

import { PATCH } from '../route';

function patch(body: unknown) {
  const req = new NextRequest(`http://localhost/api/studio/encounters/${ENC}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
  return PATCH(req, { params: Promise.resolve({ id: ENC }) });
}

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  person_id: null,
  display_name: 'Ada',
  role: 'client',
  member_id: MEMBER,
  ...over,
});

const writesMatching = (re: RegExp) => committed.filter((c) => re.test(c.sql));

beforeEach(() => {
  jest.clearAllMocks();
  existing = [];
  heldIds = [];
  committed = [];
  rolledBack = false;
  mockGetCurrentPractitioner.mockResolvedValue({ practitionerId: PRACT });
  mockDbQuery.mockResolvedValue({ rows: [{ id: ENC, practitioner_id: PRACT }] });
});

describe('PATCH encounter — participant list is diffed, never replaced', () => {
  it('an unchanged list writes nothing, even when every participant has a consent record', async () => {
    existing = [row(P1), row(P2, { display_name: 'Ben', member_id: null })];
    heldIds = [P1, P2];
    const res = await patch({
      participants: [
        { display_name: 'Ada', role: 'client', member_id: MEMBER },
        { display_name: 'Ben', role: 'client' },
      ],
    });
    expect(res.status).toBe(200);
    expect(committed).toEqual([]);
  });

  it('never issues a delete of all participants of the encounter', async () => {
    existing = [row(P1)];
    await patch({ participants: [] });
    for (const c of committed) {
      expect(c.sql).not.toMatch(/DELETE FROM encounter_participants WHERE encounter_id = \$1\s*$/);
    }
    const del = writesMatching(/DELETE FROM encounter_participants/);
    expect(del).toHaveLength(1);
    expect(del[0].params).toEqual([ENC, [P1]]);
  });

  it('adding a participant inserts only the new one and keeps existing rows', async () => {
    existing = [row(P1)];
    heldIds = [P1];
    const res = await patch({
      participants: [
        { display_name: 'Ada', role: 'client', member_id: MEMBER },
        { display_name: 'Cy', role: 'observer' },
      ],
    });
    expect(res.status).toBe(200);
    expect(writesMatching(/DELETE/)).toHaveLength(0);
    const ins = writesMatching(/INSERT INTO encounter_participants/);
    expect(ins).toHaveLength(1);
    expect(ins[0].params.slice(1)).toEqual([ENC, null, 'Cy', 'observer', null]);
  });

  it('removing a participant with a consent, stop or stream record → 409, nothing written', async () => {
    existing = [row(P1), row(P2, { display_name: 'Ben', member_id: null })];
    heldIds = [P2];
    const res = await patch({
      title: 'New title',
      participants: [{ display_name: 'Ada', role: 'client', member_id: MEMBER }],
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('participant_has_consent_record');
    expect(body.participantIds).toEqual([P2]);
    expect(rolledBack).toBe(true);
    // The title update shared the transaction and went with it.
    expect(committed).toEqual([]);
  });

  it('removing a participant with no such record deletes only that row', async () => {
    existing = [row(P1), row(P2, { display_name: 'Ben', member_id: null })];
    const res = await patch({
      participants: [{ display_name: 'Ada', role: 'client', member_id: MEMBER }],
    });
    expect(res.status).toBe(200);
    const del = writesMatching(/DELETE FROM encounter_participants/);
    expect(del).toHaveLength(1);
    expect(del[0].sql).toMatch(/id = ANY\(\$2::uuid\[\]\)/);
    expect(del[0].params).toEqual([ENC, [P2]]);
    expect(writesMatching(/INSERT/)).toHaveLength(0);
  });

  it('a row matched by id is renamed in place and never rebound to another member', async () => {
    existing = [row(P1)];
    heldIds = [P1];
    const res = await patch({
      participants: [{ id: P1, display_name: 'Ada L.', role: 'client', member_id: 'someone-else' }],
    });
    expect(res.status).toBe(200);
    expect(writesMatching(/DELETE|INSERT/)).toHaveLength(0);
    const upd = writesMatching(/UPDATE encounter_participants/);
    expect(upd).toHaveLength(1);
    expect(upd[0].sql).not.toMatch(/member_id|person_id/);
    expect(upd[0].params).toEqual(['Ada L.', 'client', P1, ENC]);
  });

  it('an id-only entry keeps the row exactly as it is (no reset to Unknown/client)', async () => {
    existing = [row(P1, { display_name: 'Dr. Ada', role: 'supervisor' })];
    heldIds = [P1];
    const res = await patch({ participants: [{ id: P1 }] });
    expect(res.status).toBe(200);
    expect(committed).toEqual([]);
  });

  it('an id from another encounter never matches: it is treated as a new participant', async () => {
    existing = [row(P1)];
    await patch({
      participants: [
        { display_name: 'Ada', role: 'client', member_id: MEMBER },
        { id: P2, display_name: 'Ben', role: 'client' },
      ],
    });
    expect(writesMatching(/DELETE|UPDATE/)).toHaveLength(0);
    const ins = writesMatching(/INSERT INTO encounter_participants/);
    expect(ins).toHaveLength(1);
    expect(ins[0].params[0]).not.toBe(P2);
  });

  it('renaming WITHOUT an id is a removal plus an addition, so it is refused when a record exists', async () => {
    existing = [row(P1)];
    heldIds = [P1];
    const res = await patch({ participants: [{ display_name: 'Ada L.', role: 'client', member_id: MEMBER }] });
    expect(res.status).toBe(409);
    expect(committed).toEqual([]);
  });

  it('two identical incoming entries match two existing rows one-to-one', async () => {
    existing = [row(P1, { member_id: null }), row(P2, { member_id: null })];
    await patch({
      participants: [
        { display_name: 'Ada', role: 'client' },
        { display_name: 'Ada', role: 'client' },
        { display_name: 'Ada', role: 'client' },
      ],
    });
    expect(writesMatching(/DELETE/)).toHaveLength(0);
    expect(writesMatching(/INSERT/)).toHaveLength(1);
  });

  it('a PATCH without participants leaves the participant table alone', async () => {
    existing = [row(P1)];
    const res = await patch({ title: 'T' });
    expect(res.status).toBe(200);
    expect(committed).toHaveLength(1);
    expect(committed[0].sql).toMatch(/UPDATE encounters SET title = \$1/);
    expect(committed[0].params).toEqual(['T', ENC]);
  });

  it('unauthenticated → 401 and a foreign encounter → 404, with no transaction', async () => {
    mockGetCurrentPractitioner.mockResolvedValueOnce(null);
    expect((await patch({ participants: [] })).status).toBe(401);
    mockDbQuery.mockResolvedValueOnce({ rows: [] });
    expect((await patch({ participants: [] })).status).toBe(404);
    expect(committed).toEqual([]);
    expect(rolledBack).toBe(false);
  });
});
