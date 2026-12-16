/**
 * @jest-environment node
 *
 * CLINICAL-IPP-HOLD (W-2 / LA-01): the four clinical IPP routes refuse every
 * caller on purpose, before reading the body or calling anything.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { CLINICAL_IPP_HOLD } from '@/lib/clinical/ippClinicalHold';

const ROUTES: Array<[string, Array<'GET' | 'POST'>]> = [
  ['analysis', ['POST']],
  ['assessment', ['POST', 'GET']],
  ['scoring', ['POST']],
  ['treatment-planning', ['POST']],
];

describe('clinical IPP hold', () => {
  const fetchSpy = jest.fn(() => { throw new Error('no outbound call expected'); });
  beforeAll(() => { (globalThis as { fetch: unknown }).fetch = fetchSpy; });

  it('is unconditional: a constant, with no flag or env override', () => {
    expect(CLINICAL_IPP_HOLD).toBe(true);
    const src = readFileSync(path.join(process.cwd(), 'lib/clinical/ippClinicalHold.ts'), 'utf8');
    expect(src).not.toMatch(/process\.env/);
  });

  it('POST /api/maia/ipp-conversation refuses a fictional caller', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@/app/api/maia/ipp-conversation/route');
    const res = await mod.POST(new NextRequest('http://localhost/api/maia/ipp-conversation', {
      method: 'POST', body: JSON.stringify({ userId: 'fictional', conversationId: 'c1', message: 'hello' }),
      headers: { 'content-type': 'application/json' },
    }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'clinical_ipp_on_hold' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  for (const [name, methods] of ROUTES) {
    for (const method of methods) {
      it(`${method} /api/clinical/ipp/${name} refuses a fictional practitioner claim`, async () => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require(`@/app/api/clinical/ipp/${name}/route`);
        const req = new NextRequest(`http://localhost/api/clinical/ipp/${name}?userId=fictional`, {
          method,
          ...(method === 'POST'
            ? { body: JSON.stringify({ userId: '00000000-0000-4000-8000-0000000000c1', clientAge: 30 }), headers: { 'content-type': 'application/json' } }
            : {}),
        });
        const res = await mod[method](req);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ success: false, error: 'clinical_ipp_on_hold' });
        expect(fetchSpy).not.toHaveBeenCalled();
      });
    }
  }
});
