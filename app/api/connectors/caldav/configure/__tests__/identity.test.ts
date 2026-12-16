/**
 * Disconnecting acts on the verified session's own account only; an account named in the request is ignored.
 * Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({ deleteConnector: jest.fn().mockResolvedValue(true), upsertConnector: jest.fn() }));
jest.mock('@/lib/connectors/caldav/caldavConnector', () => ({ configureCalDAV: jest.fn().mockResolvedValue({ calendars: [] }) }));


import { DELETE, POST } from '../route';
import { configureCalDAV } from '@/lib/connectors/caldav/caldavConnector';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { deleteConnector } from '@/lib/connectors/connectorDb';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const del = deleteConnector as jest.MockedFunction<typeof deleteConnector>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const req = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as never;

beforeEach(() => jest.clearAllMocks());

it('an account named in the request is never the one disconnected', async () => {
  resolve.mockResolvedValue(ME);
  const res = await DELETE(req({ userId: OTHER }));
  expect(res.status).toBe(200);
  expect(del).toHaveBeenCalledTimes(1);
  expect(del).toHaveBeenCalledWith(ME, 'caldav');
  expect(del).not.toHaveBeenCalledWith(OTHER, expect.anything());
});

it('without a verified session nothing is disconnected', async () => {
  resolve.mockResolvedValue(null);
  const res = await DELETE(req({ userId: OTHER }));
  expect(res.status).toBe(401);
  expect(del).not.toHaveBeenCalled();
});

const CREDS = { serverUrl: 'https://calendar.example.test', username: 'fictional', password: 'not-a-real-password' };

it('configuring stores the calendar for the session account, never one named in the request', async () => {
  resolve.mockResolvedValue(ME);
  const res = await POST(req({ userId: OTHER, ...CREDS }));
  expect(res.status).toBe(200);
  expect(configureCalDAV).toHaveBeenCalledTimes(1);
  expect((configureCalDAV as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it('configuring without a verified session stores nothing', async () => {
  resolve.mockResolvedValue(null);
  expect((await POST(req({ userId: OTHER, ...CREDS }))).status).toBe(401);
  expect(configureCalDAV).not.toHaveBeenCalled();
});
