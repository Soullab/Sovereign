/**
 * @jest-environment node
 *
 * UNAUTH-ROUTE-HOLD (founder ruling 2026-11-29): held routes refuse every caller,
 * before reading input, touching the database or calling any provider.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';

const query = jest.fn(() => { throw new Error('no database call expected'); });
jest.mock('@/lib/db/postgres', () => ({ query, queryOne: query, pool: {}, getPool: () => ({ query }) }));

const ROUTES: Array<[string, Array<'GET' | 'POST'>]> = [
  ['conversations/export', ['GET', 'POST']],
  ['voice/webrtc-session', ['POST']],
  ['library/ask-jeeves', ['GET', 'POST']],
  ['account/storage-consent', ['GET', 'POST']],
];

describe('unauthenticated route hold', () => {
  const fetchSpy = jest.fn(() => { throw new Error('no outbound call expected'); });
  beforeAll(() => { (globalThis as { fetch: unknown }).fetch = fetchSpy; });

  it('is unconditional: a constant, with no flag or env override', () => {
    const src = readFileSync(path.join(process.cwd(), 'lib/security/unauthenticatedRouteHold.ts'), 'utf8');
    expect(src).toMatch(/export const UNAUTH_ROUTE_HOLD = true as const/);
    expect(src).not.toMatch(/process\.env/);
  });

  for (const [route, methods] of ROUTES) {
    for (const method of methods) {
      it(`${method} /api/${route} refuses every caller`, async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require(`@/app/api/${route}/route`);
        const url = `http://localhost/api/${route}?userId=00000000-0000-4000-8000-0000000000d1`;
        const req = new NextRequest(url, {
          method,
          ...(method === 'POST'
            ? { body: JSON.stringify({ memberId: '00000000-0000-4000-8000-0000000000d1', query: 'fictional', sdp: 'v=0', conversationsServer: true }), headers: { 'content-type': 'application/json' } }
            : {}),
        });
        const res = await mod[method](req);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ success: false, error: 'route_on_hold' });
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(query).not.toHaveBeenCalled();
      });
    }
  }
});
