/**
 * Journey withdrawal fails closed (R20 #1793 W7): when the withdrawal cannot be
 * recorded and sealed, the writer gets a plain refusal, nothing is withdrawn,
 * and no error detail reaches the client or the log.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/writersStudio/betaAccessServer', () => ({ writersStudioStanding: jest.fn() }));
jest.mock('@/lib/writersStudio/journeyServer', () => ({ withdrawJourneyAnswer: jest.fn(), shareJourneyAnswer: jest.fn() }));

import { PATCH } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { writersStudioStanding } from '@/lib/writersStudio/betaAccessServer';
import { withdrawJourneyAnswer } from '@/lib/writersStudio/journeyServer';

const PELL = 'cccccccc-0000-4000-8000-00000000000c';
const ANSWER = '11111111-2222-4333-8444-555555555555';
const req = (body: unknown) => ({ json: async () => body }) as never;
const ctx = { params: Promise.resolve({ answerId: ANSWER }) };

beforeEach(() => {
  jest.clearAllMocks();
  (getMemberIdFromRequest as jest.Mock).mockResolvedValue(PELL);
  (writersStudioStanding as jest.Mock).mockResolvedValue({ admitted: true });
});

it('a failed seal answers 503 with a plain refusal and logs a code only', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  (withdrawJourneyAnswer as jest.Mock).mockRejectedValueOnce(
    Object.assign(new Error('seal failed at /srv/fictional/ledger.json'), { code: 'R20_LEDGER_SEAL_FAILED' }),
  );
  const res = await PATCH(req({ action: 'withdraw' }), ctx);
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ refusal: 'unavailable' });
  expect(JSON.stringify(log.mock.calls)).not.toContain('/srv/fictional');
  expect(JSON.stringify(log.mock.calls)).toContain('R20_LEDGER_SEAL_FAILED');
  log.mockRestore();
});

it('a recorded withdrawal still answers as before', async () => {
  (withdrawJourneyAnswer as jest.Mock).mockResolvedValueOnce({ ok: true, withdrawn: true });
  const res = await PATCH(req({ action: 'withdraw' }), ctx);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ withdrawn: true });
});
