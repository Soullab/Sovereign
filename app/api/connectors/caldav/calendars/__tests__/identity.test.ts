/**
 * Listing calendars and choosing the default calendar act on the verified session's own account; an account named
 * in the request is ignored. Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({ getConnector: jest.fn().mockResolvedValue({ status: 'connected', config: {} }) }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn().mockResolvedValue({ rows: [{ config_encrypted: { password: 'fictional' } }] }) }));
jest.mock('@/lib/connectors/caldav/caldavConnector', () => ({
  listMemberCalendars: jest.fn().mockResolvedValue([]), setDefaultCalendar: jest.fn().mockResolvedValue(undefined),
}));

import { GET, POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getConnector } from '@/lib/connectors/connectorDb';
import { query } from '@/lib/db/postgres';
import { listMemberCalendars, setDefaultCalendar } from '@/lib/connectors/caldav/caldavConnector';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const get = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/connectors/caldav/calendars?${qs}`), headers: new Headers() }) as never;
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;

beforeEach(() => jest.clearAllMocks());

it('listing naming another account lists only the session account, and reads only its credentials', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(get(`userId=${OTHER}`))).status).toBe(200);
  expect(getConnector).toHaveBeenCalledWith(ME, 'caldav');
  expect((query as jest.Mock).mock.calls[0][1]).toEqual([ME, 'caldav']);
  expect((listMemberCalendars as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it('choosing the default calendar naming another account changes only the session account', async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ userId: OTHER, calendarUrl: 'https://calendar.example.test/fictional' }))).status).toBe(200);
  expect(setDefaultCalendar).toHaveBeenCalledWith(ME, 'https://calendar.example.test/fictional');
  expect(setDefaultCalendar).not.toHaveBeenCalledWith(OTHER, expect.anything());
});

it('without a verified session nothing is read or changed', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(get(`userId=${OTHER}`))).status).toBe(401);
  expect((await POST(post({ userId: OTHER, calendarUrl: 'https://calendar.example.test/x' }))).status).toBe(401);
  expect(getConnector).not.toHaveBeenCalled();
  expect(setDefaultCalendar).not.toHaveBeenCalled();
});
