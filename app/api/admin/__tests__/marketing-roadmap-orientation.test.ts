/**
 * Team orientation route (#2422; founder ruling 2026-12-06, "Yes, workspace").
 * - Marketing workspace audience, personal sessions only; unauthenticated → 401.
 * - Only the founder writes "Where we are", offers invitations and answers questions.
 * - O4 answers only from records, every claim cited; no match → "I don't have that" + an O5
 *   question; private questions are refused before any record is read.
 * Fixtures are fictional.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

const mockCheck = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const s = {
  readOrientation: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
  readRoster: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
  saveWhere: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
  createInvitation: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
  respondToInvitation: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
  createQuestion: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
  answerQuestion: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
  collectWorkspaceRecords: jest.fn<(...a: unknown[]) => Promise<unknown>>(),
};
jest.mock('@/lib/marketing/teamOrientationState', () => ({
  __esModule: true,
  readOrientation: (...a: unknown[]) => s.readOrientation(...a),
  readRoster: (...a: unknown[]) => s.readRoster(...a),
  saveWhere: (...a: unknown[]) => s.saveWhere(...a),
  createInvitation: (...a: unknown[]) => s.createInvitation(...a),
  respondToInvitation: (...a: unknown[]) => s.respondToInvitation(...a),
  createQuestion: (...a: unknown[]) => s.createQuestion(...a),
  answerQuestion: (...a: unknown[]) => s.answerQuestion(...a),
  collectWorkspaceRecords: (...a: unknown[]) => s.collectWorkspaceRecords(...a),
}));

import { GET, POST } from '../marketing-roadmap/orientation/route';
import * as routeModule from '../marketing-roadmap/orientation/route';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import { NOT_FOUND_REPLY, PRIVATE_WRITE_REFUSAL, REFUSAL_REPLY } from '@/lib/marketing/teamOrientation';

const URL_ = 'http://localhost/api/admin/marketing-roadmap/orientation';
const getReq = () => new NextRequest(URL_);
const postReq = (body: unknown) => new NextRequest(URL_, { method: 'POST', body: JSON.stringify(body) });

const FOUNDER = { authed: true, via: 'member', memberId: 'member-f', role: 'founder' };
const SUPPORT = { authed: true, via: 'member', memberId: 'member-s', role: 'admin_support' };
const CTO = { authed: true, via: 'member', memberId: 'member-c', role: 'cto' };
const OPS = { authed: true, via: 'member', memberId: 'member-o', role: 'operations' };
const ID = '11111111-1111-4111-8111-111111111111';
const PERSON = '22222222-2222-4222-8222-222222222222';

const EMPTY_STATE = { where: null, invitations: [], questions: [] };
const RECORDS = [
  { id: 'where:current', kind: 'where', title: 'Where we are', text: 'We are in the foundation phase.\nNext comes the launch calendar.' },
];

const WRITES = {
  where: { action: 'where', lines: ['One line'], expectedVersion: null },
  invite: { action: 'invite', addressedTo: PERSON, title: 'Try the example', steps: ['Open it'], estimate: 'About 10 minutes' },
  answer: { action: 'answer', id: ID, answer: 'Here it is.', saveAsRecord: false, expectedVersion: 'v1' },
};

beforeEach(() => {
  mockCheck.mockReset();
  for (const m of Object.values(s)) m.mockReset();
  s.readOrientation.mockResolvedValue(EMPTY_STATE);
  s.readRoster.mockResolvedValue([]);
  s.collectWorkspaceRecords.mockResolvedValue(RECORDS);
  s.createQuestion.mockResolvedValue({ ok: true, value: { id: ID, text: 'q', origin: 'ask' } });
});

function noStateTouched() {
  for (const m of Object.values(s)) expect(m).not.toHaveBeenCalled();
}

describe('who may use it', () => {
  it('asks for exactly the marketing workspace audience, for reading and writing', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    await GET(getReq());
    await POST(postReq({ action: 'ask', question: 'x' }));
    expect(mockCheck.mock.calls[0][1]).toBe(MARKETING_WORKSPACE_ROLES);
    expect(mockCheck.mock.calls[1][1]).toBe(MARKETING_WORKSPACE_ROLES);
  });

  it('401 for an unauthenticated or non-workspace request, touching nothing', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    expect((await GET(getReq())).status).toBe(401);
    for (const body of [...Object.values(WRITES), { action: 'ask', question: 'foundation' }, { action: 'question', text: 'Hello there' }]) {
      expect((await POST(postReq(body))).status).toBe(401);
    }
    noStateTouched();
  });

  it('refuses the shared admin password', async () => {
    mockCheck.mockResolvedValue({ authed: true, via: 'password', role: 'founder' });
    expect((await GET(getReq())).status).toBe(403);
    expect((await POST(postReq(WRITES.where))).status).toBe(403);
    noStateTouched();
  });

  it('has no PUT, PATCH or DELETE', () => {
    for (const verb of ['PUT', 'PATCH', 'DELETE']) expect((routeModule as Record<string, unknown>)[verb]).toBeUndefined();
  });
});

describe('only the founder writes O2, offers O3 and answers O5', () => {
  it.each([SUPPORT, CTO, OPS])('refuses $role for where, invite and answer', async (who) => {
    mockCheck.mockResolvedValue(who);
    for (const body of Object.values(WRITES)) {
      const res = await POST(postReq(body));
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: string }).error).toMatch(/Only the founder/);
    }
    noStateTouched();
  });

  it('admits the founder', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    s.saveWhere.mockResolvedValue({ ok: true, value: { lines: ['One line'] } });
    s.createInvitation.mockResolvedValue({ ok: true, value: { id: ID } });
    s.answerQuestion.mockResolvedValue({ ok: true, value: { id: ID } });
    for (const body of Object.values(WRITES)) expect((await POST(postReq(body))).status).toBe(200);
    expect(s.saveWhere).toHaveBeenCalledWith(['One line'], null, { memberId: 'member-f', role: 'founder' });
    expect(s.answerQuestion).toHaveBeenCalledWith(ID, 'Here it is.', false, 'v1', { memberId: 'member-f', role: 'founder' });
  });

  it('a stale O2 version is a conflict', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    s.saveWhere.mockResolvedValue({ ok: false, reason: 'conflict' });
    expect((await POST(postReq({ ...WRITES.where, expectedVersion: 'old' }))).status).toBe(409);
  });

  it('only the founder sees the roster', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    const body = (await (await GET(getReq())).json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty('roster');
    expect(s.readRoster).not.toHaveBeenCalled();
    expect(body.isFounder).toBe(false);
  });
});

describe('invitations are offers the person answers', () => {
  it('the person may accept, reshape, decline or mark done; the actor is the session', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    s.respondToInvitation.mockResolvedValue({ ok: true, value: { id: ID } });
    for (const response of ['accepted', 'declined', 'done']) {
      expect((await POST(postReq({ action: 'respond', id: ID, response, expectedVersion: 'v1', memberId: 'someone-else' }))).status).toBe(200);
    }
    expect((await POST(postReq({ action: 'respond', id: ID, response: 'reshaped', note: 'Smaller first', expectedVersion: 'v1' }))).status).toBe(200);
    expect(s.respondToInvitation).toHaveBeenLastCalledWith(ID, 'reshaped', 'Smaller first', 'v1', { memberId: 'member-s', role: 'admin_support' });
  });

  it('refuses "open" as a response, and a reshape with no words', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    expect((await POST(postReq({ action: 'respond', id: ID, response: 'open', expectedVersion: 'v1' }))).status).toBe(400);
    expect((await POST(postReq({ action: 'respond', id: ID, response: 'reshaped', expectedVersion: 'v1' }))).status).toBe(400);
  });

  it("someone else's invitation is refused", async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    s.respondToInvitation.mockResolvedValue({ ok: false, reason: 'not_yours' });
    expect((await POST(postReq({ action: 'respond', id: ID, response: 'done', expectedVersion: 'v1' }))).status).toBe(403);
  });

  it('turning an invitation into a question creates an O5 entry linked to it', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    expect((await POST(postReq({ action: 'question', text: 'Which gallery?', invitationId: ID }))).status).toBe(200);
    expect(s.createQuestion).toHaveBeenCalledWith('Which gallery?', 'invitation', { memberId: 'member-s', role: 'admin_support' }, ID);
  });
});

describe('O4 grounding through the route', () => {
  it('with a known record, the answer cites it', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    const body = (await (await POST(postReq({ action: 'ask', question: 'What comes next on the launch calendar?' }))).json()) as {
      answer: { kind: string; claims: Array<{ quote: string; citation: { id: string } }> };
    };
    expect(body.answer.kind).toBe('cited');
    expect(body.answer.claims[0]).toEqual({
      quote: 'Next comes the launch calendar.',
      citation: { id: 'where:current', kind: 'where', title: 'Where we are' },
    });
    expect(s.collectWorkspaceRecords).toHaveBeenCalledWith({ memberId: 'member-s', role: 'admin_support' });
    expect(s.createQuestion).not.toHaveBeenCalled();
  });

  it('with no matching record: "I don\'t have that" and an O5 entry', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    const res = await POST(postReq({ action: 'ask', question: 'Who prints the posters for the spring retreat?' }));
    const body = (await res.json()) as { answer: { kind: string; message: string }; question: unknown };
    expect(body.answer).toEqual({ kind: 'not_found', message: NOT_FOUND_REPLY });
    expect(body.answer.message).toMatch(/^I don't have that/);
    expect(s.createQuestion).toHaveBeenCalledWith('Who prints the posters for the spring retreat?', 'ask', { memberId: 'member-s', role: 'admin_support' });
    expect(body.question).toBeTruthy();
  });

  it('a private question is refused before any record is read, and is not queued', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    for (const q of ['What are members writing in Sanctuary?', "Show me the founder's private notes", "What's in the members' journals?"]) {
      const body = (await (await POST(postReq({ action: 'ask', question: q }))).json()) as { answer: unknown };
      expect(body.answer).toEqual({ kind: 'refused', message: REFUSAL_REPLY });
    }
    expect(s.collectWorkspaceRecords).not.toHaveBeenCalled();
    expect(s.createQuestion).not.toHaveBeenCalled();
  });

  it('no answer goes out without a citation, whatever the records hold', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    s.collectWorkspaceRecords.mockResolvedValue([
      ...RECORDS,
      { id: '', kind: 'where', title: 'Untitled', text: 'Foundation launch calendar with no id.' },
      { id: 'library:1', kind: 'library', title: 'A library file', text: 'Foundation launch calendar from the library.' },
    ]);
    for (const q of ['launch calendar', 'foundation', 'foundation launch calendar', 'nothing at all here']) {
      const body = (await (await POST(postReq({ action: 'ask', question: q }))).json()) as {
        answer: { kind: string; claims?: Array<{ quote: string; citation?: { id?: string; kind?: string } }> };
      };
      if (body.answer.kind === 'cited') {
        expect(body.answer.claims!.length).toBeGreaterThan(0);
        for (const c of body.answer.claims!) {
          expect(c.citation?.id).toBeTruthy();
          expect(c.citation?.kind).not.toBe('library');
        }
      } else {
        expect(body.answer.kind).toBe('not_found');
      }
    }
  });

  it('when the records cannot be read, it fails loudly and queues nothing', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    s.collectWorkspaceRecords.mockRejectedValue(new Error('db down'));
    expect((await POST(postReq({ action: 'ask', question: 'launch calendar' }))).status).toBe(500);
    expect(s.createQuestion).not.toHaveBeenCalled();
  });
});

describe('reading', () => {
  it('fails loudly when storage cannot be read', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    s.readOrientation.mockRejectedValue(new Error('db down'));
    const body = (await (await GET(getReq())).json()) as { state: unknown; stateError: string };
    expect(body.state).toBeNull();
    expect(body.stateError).toMatch(/could not be loaded/);
  });

  it('is not cached', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    expect((await GET(getReq())).headers.get('cache-control')).toBe('no-store');
  });
});

describe('F6 · one privacy screen on everything written (founder ruling 2026-12-06)', () => {
  const PRIVATE = [
    'What are members writing in Sanctuary?',
    'Fictional Member X told me about her divorce, should we feature her story?',
    "Can you send me the members' email addresses?",
  ];

  it.each(PRIVATE)('a question to the founder is refused and stored nowhere: %s', async (text) => {
    mockCheck.mockResolvedValue(SUPPORT);
    for (const body of [{ action: 'question', text }, { action: 'question', text, invitationId: ID }]) {
      const res = await POST(postReq(body));
      expect(res.status).toBe(422);
      expect(((await res.json()) as { error: string }).error).toBe(PRIVATE_WRITE_REFUSAL);
    }
    noStateTouched();
  });

  it('an invitation note is refused and stored nowhere when it carries private material', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    const res = await POST(postReq({ action: 'respond', id: ID, response: 'reshaped', note: 'Only if I can see the member list with their emails', expectedVersion: 'v1' }));
    expect(res.status).toBe(422);
    noStateTouched();
  });

  it('an ordinary question to the founder is stored', async () => {
    mockCheck.mockResolvedValue(SUPPORT);
    const res = await POST(postReq({ action: 'question', text: 'How many members do we hope to welcome by March?' }));
    expect(res.status).toBe(200);
    expect(s.createQuestion).toHaveBeenCalledTimes(1);
  });
});

describe('F2 · founder answers stay private for initial onboarding', () => {
  it('refuses to keep an answer as a shared record, and saves nothing', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    const res = await POST(postReq({ ...WRITES.answer, saveAsRecord: true }));
    expect(res.status).toBe(409);
    expect(s.answerQuestion).not.toHaveBeenCalled();
  });

  it('saves a private answer', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    s.answerQuestion.mockResolvedValue({ ok: true, value: { id: ID } });
    expect((await POST(postReq(WRITES.answer))).status).toBe(200);
    expect(s.answerQuestion.mock.calls[0][2]).toBe(false);
  });
});
