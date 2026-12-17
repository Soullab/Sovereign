/**
 * Reading and creating calendar events act on the verified session's own account; an account named in the request
 * is ignored. Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({
  getConnector: jest.fn().mockResolvedValue({ status: 'connected', config: { serverUrl: 'https://calendar.example.test' } }),
  touchLastUsed: jest.fn(),
}));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn().mockResolvedValue({ rows: [{ config_encrypted: { password: 'fictional' } }] }) }));
const fetchEvents = jest.fn().mockResolvedValue([]);
const createEvent = jest.fn().mockResolvedValue('event-1');
jest.mock('@/lib/calendar/CalDAVService', () => ({ CalDAVService: jest.fn().mockImplementation(() => ({ fetchEvents, createEvent })) }));

import { GET, POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getConnector } from '@/lib/connectors/connectorDb';
import { query } from '@/lib/db/postgres';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const get = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/connectors/caldav/events?${qs}`), headers: new Headers() }) as never;
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;
const event = { title: 'Fictional', startTime: '2030-01-01T10:00:00Z', endTime: '2030-01-01T11:00:00Z' };

beforeEach(() => jest.clearAllMocks());

it('reading naming another account reads only the session account, with only its credentials', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(get(`userId=${OTHER}`))).status).toBe(200);
  expect(getConnector).toHaveBeenCalledWith(ME, 'caldav');
  expect((query as jest.Mock).mock.calls[0][1]).toEqual([ME, 'caldav']);
  expect(getConnector).not.toHaveBeenCalledWith(OTHER, expect.anything());
});

it('creating an event naming another account writes only through the session account', async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ userId: OTHER, ...event }))).status).toBe(200);
  expect(getConnector).toHaveBeenCalledWith(ME, 'caldav');
  expect(getConnector).not.toHaveBeenCalledWith(OTHER, expect.anything());
  expect(createEvent).toHaveBeenCalledTimes(1);
});

it('without a verified session nothing is read or created', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(get(`userId=${OTHER}`))).status).toBe(401);
  expect((await POST(post({ userId: OTHER, ...event }))).status).toBe(401);
  expect(getConnector).not.toHaveBeenCalled();
  expect(createEvent).not.toHaveBeenCalled();
});
