/**
 * Usage counted at save (founder ruling 2026-11-30, follows MKT-D5).
 *
 * Production showed 1,371 member turns in 90 days against 15 counted turns:
 * only one return path of /api/between/chat counted, and other surfaces saved
 * turns without counting. Member turns are now counted where they become
 * durable (TurnsStore), exactly once, with no content and no tokens.
 */

const query = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => query(...a) }));
jest.mock('@/lib/sanctuary/turnPosture', () => ({
  contentWritable: (posture: { sanctuary?: boolean }) => !posture?.sanctuary,
}));
jest.mock('@/lib/provenance/provenance', () => ({
  Provenance: { mint: () => ({ toJson: () => ({}) }) },
}));
const recordUsage = jest.fn().mockResolvedValue(undefined);
jest.mock('@/lib/limits/LimitsEnforcer', () => ({
  LimitsEnforcer: { recordUsage: (...a: unknown[]) => recordUsage(...a) },
}));

import { readFileSync } from 'fs';
import { join } from 'path';
import { TurnsStore } from '@/lib/memory/stores/TurnsStore';

const MEMBER = '3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f';
const normal = {} as any;
const sanctuary = { sanctuary: true } as any;

beforeEach(() => {
  query.mockReset();
  recordUsage.mockClear();
});

describe('TurnsStore counts member turns at save', () => {
  it('addExchange counts the member turn once', async () => {
    query.mockResolvedValue({ rows: [], rowCount: 1 });
    await TurnsStore.addExchange(normal, MEMBER, 's1', 'hi', 'hello', 'ex-1');
    expect(recordUsage).toHaveBeenCalledTimes(1);
    expect(recordUsage).toHaveBeenCalledWith({ memberId: MEMBER, tier: 'free', resource: 'text' });
  });

  it('an idempotent replay (ON CONFLICT DO NOTHING) is not counted again', async () => {
    query.mockResolvedValue({ rows: [], rowCount: 0 });
    await TurnsStore.addExchange(normal, MEMBER, 's1', 'hi', 'hello', 'ex-1');
    await TurnsStore.addExchangeTurn(normal, { userId: MEMBER, role: 'user', content: 'hi', exchangeId: 'ex-1' });
    expect(recordUsage).not.toHaveBeenCalled();
  });

  it('addExchangeTurn counts the member half only', async () => {
    query.mockResolvedValue({ rows: [], rowCount: 1 });
    await TurnsStore.addExchangeTurn(normal, { userId: MEMBER, role: 'user', content: 'hi', exchangeId: 'ex-2' });
    await TurnsStore.addExchangeTurn(normal, { userId: MEMBER, role: 'assistant', content: 'yo', exchangeId: 'ex-2' });
    expect(recordUsage).toHaveBeenCalledTimes(1);
  });

  it('addTurn counts user turns, not MAIA turns or translations', async () => {
    query.mockResolvedValue({ rows: [{ id: 't1' }], rowCount: 1 });
    await TurnsStore.addTurn(normal, { userId: MEMBER, role: 'user', content: 'hi' });
    await TurnsStore.addTurn(normal, { userId: MEMBER, role: 'assistant', content: 'yo' });
    await TurnsStore.addTranslation(normal, { userId: MEMBER, content: 'x', toSystem: 'y' });
    expect(recordUsage).toHaveBeenCalledTimes(1);
  });

  it('sanctuary turns are never saved and never counted', async () => {
    query.mockResolvedValue({ rows: [], rowCount: 1 });
    await TurnsStore.addExchange(sanctuary, MEMBER, 's1', 'hi', 'hello', 'ex-3');
    expect(query).not.toHaveBeenCalled();
    expect(recordUsage).not.toHaveBeenCalled();
  });

  it('anon ids count as anon; unrecognised ids are not counted', async () => {
    query.mockResolvedValue({ rows: [], rowCount: 1 });
    await TurnsStore.addExchange(normal, 'anon:abc', 's1', 'hi', 'hello', 'ex-4');
    await TurnsStore.addExchange(normal, 'explorer-7', 's1', 'hi', 'hello', 'ex-5');
    expect(recordUsage).toHaveBeenCalledTimes(1);
    expect(recordUsage).toHaveBeenCalledWith({ anonId: 'anon:abc', tier: 'free', resource: 'text' });
  });

  it('passes no content to the counter', async () => {
    query.mockResolvedValue({ rows: [], rowCount: 1 });
    await TurnsStore.addExchange(normal, MEMBER, 's1', 'SECRET-UTTERANCE', 'SECRET-REPLY', 'ex-6');
    expect(JSON.stringify(recordUsage.mock.calls)).not.toMatch(/SECRET/);
  });
});

describe('/api/between/chat no longer counts text turns itself', () => {
  it('has no text recordUsage call (would double-count)', () => {
    const src = readFileSync(join(process.cwd(), 'app/api/between/chat/route.ts'), 'utf8');
    expect(src).not.toMatch(/LimitsEnforcer\.recordUsage\(/);
  });
});
