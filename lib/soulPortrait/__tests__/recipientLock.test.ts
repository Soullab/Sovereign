import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';

const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({ __esModule: true, query: (s: string, p?: unknown[]) => mockQuery(s, p) }));

import { checkPortraitRecipient } from '../recipientLock';
import { fingerprintRecipient } from '@/lib/email/ledger/fingerprint';

const KEY = 'k'.repeat(40);
const base = { portraitId: 'p1', memberId: 'm1' };

describe('checkPortraitRecipient', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    mockQuery.mockReset();
    process.env.EMAIL_LEDGER_FINGERPRINT_KEY = KEY;
    delete process.env.EMAIL_LEDGER_FINGERPRINT_KEY_VERSION;
  });
  afterEach(() => { process.env = { ...saved }; });

  it('fails closed with no fingerprint key, touching no table', async () => {
    delete process.env.EMAIL_LEDGER_FINGERPRINT_KEY;
    expect(await checkPortraitRecipient({ ...base, recipientEmail: 'a@x.invalid', attested: true })).toBe('unavailable');
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('attested: stores only the fingerprint, never the address', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    expect(await checkPortraitRecipient({ ...base, recipientEmail: 'A@X.invalid ', attested: true })).toBe('allowed');
    const params = mockQuery.mock.calls[0][1] as unknown[];
    expect(params).toEqual(['p1', fingerprintRecipient('a@x.invalid')!.fingerprint, 1, 'm1']);
    expect(JSON.stringify(mockQuery.mock.calls)).not.toMatch(/x\.invalid/i);
  });

  it('allows the same address (case/space-insensitive) without attestation', async () => {
    mockQuery.mockResolvedValue({ rows: [{ recipient_fingerprint: fingerprintRecipient('a@x.invalid')!.fingerprint, key_version: 1 }] });
    expect(await checkPortraitRecipient({ ...base, recipientEmail: ' a@X.INVALID', attested: false })).toBe('allowed');
  });

  it('requires attestation for a different address', async () => {
    mockQuery.mockResolvedValue({ rows: [{ recipient_fingerprint: fingerprintRecipient('a@x.invalid')!.fingerprint, key_version: 1 }] });
    expect(await checkPortraitRecipient({ ...base, recipientEmail: 'b@x.invalid', attested: false })).toBe('attestation_required');
  });

  it('requires attestation when no lock exists yet', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    expect(await checkPortraitRecipient({ ...base, recipientEmail: 'a@x.invalid', attested: false })).toBe('attestation_required');
  });

  it('treats a lock from an older key version as a mismatch', async () => {
    process.env.EMAIL_LEDGER_FINGERPRINT_KEY_VERSION = '2';
    mockQuery.mockResolvedValue({ rows: [{ recipient_fingerprint: fingerprintRecipient('a@x.invalid')!.fingerprint, key_version: 1 }] });
    expect(await checkPortraitRecipient({ ...base, recipientEmail: 'a@x.invalid', attested: false })).toBe('attestation_required');
  });

  it('fails closed on a database error', async () => {
    mockQuery.mockRejectedValue(Object.assign(new Error('down'), { code: 'ECONNREFUSED' }));
    expect(await checkPortraitRecipient({ ...base, recipientEmail: 'a@x.invalid', attested: false })).toBe('unavailable');
  });
});
