/**
 * #1819 — /api/voice/stream-conversation takes member identity only from the
 * verified session. Runtime witness: the real POST handler is invoked with the
 * auth authority and the first member-scoped reads mocked.
 *
 * An empty `message` makes the handler return 400 right after it loads the
 * member's voice preferences, so each case observes which member those reads
 * were made for, without starting the stream.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: jest.fn(),
}));
jest.mock('@/lib/voice/voiceControlsService', () => ({
  getSystemVoiceProfile: jest.fn(async () => ({})),
  getMemberVoicePreferences: jest.fn(async () => ({})),
  mergeVoiceIntent: jest.fn(() => ({ intent: undefined, ttsProvider: null, voiceId: null })),
}));
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async () => ({ rows: [] })),
}));

import { NextRequest } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getMemberVoicePreferences } from '@/lib/voice/voiceControlsService';
import { query } from '@/lib/db/postgres';
import { POST } from '@/app/api/voice/stream-conversation/route';

const SESSION = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const session = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const prefs = getMemberVoicePreferences as jest.Mock;
const db = query as jest.Mock;

function voiceRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost/api/voice/stream-conversation', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: '', sessionId: 's-1', ...body }),
  });
}

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  session.mockReset();
  prefs.mockClear();
  db.mockClear();
});

describe('voice/stream-conversation identity (#1819)', () => {
  it('refuses a body userId that names a different member than the session', async () => {
    session.mockResolvedValue(SESSION);
    const res = await POST(voiceRequest({ userId: OTHER }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toMatchObject({ reason: 'identity_mismatch' });
    expect(prefs).not.toHaveBeenCalled();
    expect(db).not.toHaveBeenCalled();
  });

  it('acts for the session member when the claim matches', async () => {
    session.mockResolvedValue(SESSION);
    const res = await POST(voiceRequest({ userId: SESSION }));
    expect(res.status).toBe(400); // empty message — after the member reads
    expect(prefs).toHaveBeenCalledWith(SESSION);
    expect(db.mock.calls[0][1]).toEqual([SESSION]);
  });

  it('acts for the session member when no claim is sent', async () => {
    session.mockResolvedValue(SESSION);
    await POST(voiceRequest({}));
    expect(prefs).toHaveBeenCalledWith(SESSION);
  });

  it('never acts for a body userId when there is no session', async () => {
    session.mockResolvedValue(null);
    const res = await POST(voiceRequest({ userId: OTHER }));
    expect(res.status).toBe(400);
    expect(prefs).toHaveBeenCalledWith('');
    expect(prefs).not.toHaveBeenCalledWith(OTHER);
    expect(db).not.toHaveBeenCalled();
  });
});
