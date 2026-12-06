/**
 * LC-5 (#1913) D1: the turn's signal reaches both providers only when the flag is on.
 */

const mockCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ messages: { create: (...a: unknown[]) => mockCreate(...a) } })),
}));
jest.mock('../../sovereign/stanceReanchor', () => ({ logStancePre: jest.fn(), logStancePost: jest.fn() }));
jest.mock('../../db/voiceTierTelemetry', () => ({ logVoiceTierTelemetry: jest.fn().mockResolvedValue(undefined) }));

import { generateWithClaude } from '../claudeClient';
import { generateWithLocalModel } from '../localModelClient';
import { runInTurnContext, turnCounters, __resetTurnStateForTests } from '../turnContext';

const params = { systemPrompt: 'sys', userInput: 'hi' };

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
  delete process.env.MAIA_ABORT_PROPAGATION;
  __resetTurnStateForTests();
  mockCreate.mockReset().mockResolvedValue({ content: [{ type: 'text', text: 'claude reply' }] });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (global as any).fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ message: { content: 'local reply' } }) });
});
afterEach(() => jest.restoreAllMocks());

it('flag off: Claude gets no request options, local fetch gets no signal', async () => {
  const sig = new AbortController().signal;
  await runInTurnContext(sig, () => generateWithClaude(params));
  expect(mockCreate.mock.calls[0][1]).toBeUndefined();
  await runInTurnContext(sig, () => generateWithLocalModel(params));
  expect((global as any).fetch.mock.calls[0][1].signal).toBeUndefined();
});

it('flag on, inside a turn: both receive the signal; Claude gets a bounded timeout and retries', async () => {
  process.env.MAIA_ABORT_PROPAGATION = 'true';
  const sig = new AbortController().signal;
  await runInTurnContext(sig, () => generateWithClaude(params));
  expect(mockCreate.mock.calls[0][1]).toEqual({ signal: sig, timeout: 20000, maxRetries: 1 });
  await runInTurnContext(sig, () => generateWithLocalModel(params));
  expect((global as any).fetch.mock.calls[0][1].signal).toBe(sig);
});

it('flag on, outside a turn: SDK defaults as before', async () => {
  process.env.MAIA_ABORT_PROPAGATION = 'true';
  await generateWithClaude(params);
  expect(mockCreate.mock.calls[0][1]).toBeUndefined();
});

it('local in-flight count returns to zero after success and failure', async () => {
  await generateWithLocalModel(params);
  (global as any).fetch = jest.fn().mockRejectedValue(new Error('down'));
  await expect(generateWithLocalModel(params)).rejects.toBeTruthy();
  expect(turnCounters().localInFlight).toBe(0);
});
