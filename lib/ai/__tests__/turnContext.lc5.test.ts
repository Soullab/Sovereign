/**
 * LC-5 (#1913) overload protection, pieces D1 and D3.
 * D1: a released turn cancels its provider work and never falls back.
 * D3: Claude-to-local fallback only when a local slot is free.
 * Each flag off must give today's behaviour.
 */

const mockClaude = jest.fn();
const mockLocal = jest.fn();

jest.mock('../claudeClient', () => ({
  generateWithClaude: (...a: unknown[]) => mockClaude(...a),
  checkClaudeHealth: jest.fn(),
}));
jest.mock('../localModelClient', () => ({
  generateWithLocalModel: (...a: unknown[]) => mockLocal(...a),
  checkLocalModelHealth: jest.fn(),
}));
jest.mock('../kimiClient', () => ({
  generateWithKimi: jest.fn(),
  checkKimiHealth: jest.fn(),
  isKimiAvailable: () => false,
}));
jest.mock('../multiEngineOrchestrator', () => ({ generateWithMultipleEngines: jest.fn() }));
jest.mock('../sovereignRouter', () => ({ generateTextWithSovereignty: jest.fn() }));

import { generateText } from '../modelService';
import {
  runInTurnContext,
  enterLocal,
  turnCounters,
  __resetTurnStateForTests,
} from '../turnContext';

const req = { systemPrompt: 'sys', userInput: 'hello' };
const localOk = { text: 'local reply', provider: { provider: 'ollama', model: 'qwen2.5:7b', mode: 'full', latencyMs: 1 } };

beforeEach(() => {
  mockClaude.mockReset();
  mockLocal.mockReset();
  __resetTurnStateForTests();
  delete process.env.MAIA_ABORT_PROPAGATION;
  delete process.env.MAIA_FALLBACK_ADMISSION;
  delete process.env.MAIA_LOCAL_MAX_INFLIGHT;
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('flags off: behaviour unchanged', () => {
  it('a Claude failure falls back to local, inside or outside a turn', async () => {
    mockClaude.mockRejectedValue(new Error('Claude generation failed: overloaded'));
    mockLocal.mockResolvedValue(localOk);
    const ac = new AbortController();
    ac.abort();
    const r = await runInTurnContext(ac.signal, () => generateText(req));
    expect(r.text).toBe('local reply');
    expect(mockClaude).toHaveBeenCalledTimes(1);
  });

  it('a full local queue does not refuse fallback', async () => {
    process.env.MAIA_LOCAL_MAX_INFLIGHT = '1';
    enterLocal();
    mockClaude.mockRejectedValue(new Error('boom'));
    mockLocal.mockResolvedValue(localOk);
    const r = await runInTurnContext(new AbortController().signal, () => generateText(req));
    expect(r.text).toBe('local reply');
  });
});

describe('D1: MAIA_ABORT_PROPAGATION=true', () => {
  beforeEach(() => { process.env.MAIA_ABORT_PROPAGATION = 'true'; });

  it('a released turn starts no provider call', async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(runInTurnContext(ac.signal, () => generateText(req))).rejects.toMatchObject({ code: 'MAIA_TURN_ABORTED' });
    expect(mockClaude).not.toHaveBeenCalled();
    expect(mockLocal).not.toHaveBeenCalled();
  });

  it('a Claude call cancelled mid-flight does not fall back to local', async () => {
    const ac = new AbortController();
    mockClaude.mockImplementation(async () => {
      ac.abort();
      throw new Error('Claude generation failed: Request was aborted.');
    });
    await expect(runInTurnContext(ac.signal, () => generateText(req))).rejects.toMatchObject({ code: 'MAIA_TURN_ABORTED' });
    expect(mockLocal).not.toHaveBeenCalled();
    expect(turnCounters().aborted).toBeGreaterThan(0);
  });

  it('outside a turn, nothing changes (fallback still happens)', async () => {
    mockClaude.mockRejectedValue(new Error('boom'));
    mockLocal.mockResolvedValue(localOk);
    const r = await generateText(req);
    expect(r.text).toBe('local reply');
  });
});

describe('D3: MAIA_FALLBACK_ADMISSION=true', () => {
  beforeEach(() => {
    process.env.MAIA_FALLBACK_ADMISSION = 'true';
    process.env.MAIA_LOCAL_MAX_INFLIGHT = '2';
  });

  it('falls back when a local slot is free', async () => {
    enterLocal();
    mockClaude.mockRejectedValue(new Error('boom'));
    mockLocal.mockResolvedValue(localOk);
    const r = await runInTurnContext(new AbortController().signal, () => generateText(req));
    expect(r.text).toBe('local reply');
  });

  it('says busy instead of queueing when local is full', async () => {
    enterLocal();
    enterLocal();
    mockClaude.mockRejectedValue(new Error('boom'));
    await expect(runInTurnContext(new AbortController().signal, () => generateText(req))).rejects.toMatchObject({ code: 'MAIA_CAPACITY_BUSY' });
    expect(mockLocal).not.toHaveBeenCalled();
    expect(turnCounters().fallbackRefusedBusy).toBe(1);
  });

  it('slots come back when released', async () => {
    const leaveA = enterLocal();
    const leaveB = enterLocal();
    leaveA();
    leaveA(); // double release is harmless
    leaveB();
    expect(turnCounters().localInFlight).toBe(0);
  });

  it('outside a MAIA turn, fallback is not gated', async () => {
    enterLocal();
    enterLocal();
    mockClaude.mockRejectedValue(new Error('boom'));
    mockLocal.mockResolvedValue(localOk);
    const r = await generateText(req);
    expect(r.text).toBe('local reply');
  });
});

describe('settings are bounded', () => {
  it('malformed or out-of-range values fall back to safe bounds', () => {
    const tc = jest.requireActual('../turnContext');
    process.env.MAIA_LOCAL_MAX_INFLIGHT = 'abc';
    process.env.MAIA_CLAUDE_TURN_TIMEOUT_MS = '90000';
    process.env.MAIA_CLAUDE_TURN_MAX_RETRIES = '5';
    expect(tc.localMaxInFlight()).toBe(4);
    expect(tc.claudeTurnTimeoutMs()).toBe(24000);
    expect(tc.claudeTurnMaxRetries()).toBe(1);
    delete process.env.MAIA_CLAUDE_TURN_TIMEOUT_MS;
    delete process.env.MAIA_CLAUDE_TURN_MAX_RETRIES;
  });
});
