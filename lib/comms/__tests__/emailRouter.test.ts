import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const mockSendEmail = jest.fn<(o: Record<string, unknown>) => Promise<Record<string, unknown>>>();
jest.mock('@/lib/email/sendEmail', () => ({ sendEmail: (o: Record<string, unknown>) => mockSendEmail(o) }));

import { EmailRouter, buildPractitionerFrom, sanitizeDisplayName } from '../emailRouter';

const payload = { to: 'c@example.invalid', subject: 's', bodyText: 't', purpose: 'practitioner:scheduled-send', sourceRef: 'row-1' };

beforeEach(() => mockSendEmail.mockReset());

describe('EmailRouter', () => {
  it('never imports Resend or the BYO integrations', () => {
    const src = readFileSync(join(process.cwd(), 'lib/comms/emailRouter.ts'), 'utf8');
    expect(src).not.toMatch(/from ['"]resend['"]|ResendProvider|practitioner\/integrations/);
  });
  it('sends as "<name> via Soullab" from the managed mailbox with the practitioner as reply-to', async () => {
    mockSendEmail.mockResolvedValue({ success: true, id: 'm1' });
    const r = await new EmailRouter('pid').send({ ...payload, replyTo: 'ada@example.invalid' }, { fromName: 'Ada L.' });
    expect(r).toEqual({ success: true, id: 'm1', status: 'sent', provider: 'soullab' });
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({
      from: 'Ada L. via Soullab <noreply@soullab.life>',
      replyTo: 'ada@example.invalid',
      purpose: 'practitioner:scheduled-send',
      practitionerId: 'pid',
      sourceRef: 'row-1',
    }));
  });
  it('maps awaitingApproval to status awaiting_approval', async () => {
    mockSendEmail.mockResolvedValue({ success: false, awaitingApproval: true, error: 'x' });
    expect(await new EmailRouter('pid').send(payload, { fromName: 'Ada' })).toMatchObject({ success: false, status: 'awaiting_approval' });
  });
  it('maps other failures and exceptions to failed', async () => {
    mockSendEmail.mockResolvedValueOnce({ success: false, error: 'boom' });
    expect(await new EmailRouter('pid').send(payload, { fromName: 'Ada' })).toMatchObject({ status: 'failed', error: 'boom' });
    mockSendEmail.mockRejectedValueOnce(new Error('thrown'));
    expect(await new EmailRouter('pid').send(payload, { fromName: 'Ada' })).toMatchObject({ status: 'failed' });
  });
});

describe('deferred capacity refusals', () => {
  it.each(['practitioner_daily_limit', 'practitioner_capacity', 'practitioner_capacity_unavailable'])('%s -> deferred', async (code) => {
    mockSendEmail.mockResolvedValue({ success: false, providerCode: code, error: 'x' });
    expect(await new EmailRouter('pid').send(payload, { fromName: 'Ada' })).toMatchObject({ status: 'deferred', code, success: false });
  });
});

describe('display name sanitising', () => {
  it('strips CR/LF, angle brackets, quotes and @, and caps length', () => {
    const evil = 'Ada"\r\nBcc: x@y.z <evil@x.y> (c) [d] \\e' + 'a'.repeat(200);
    const out = sanitizeDisplayName(evil);
    expect(out).not.toMatch(/[\r\n<>"@:()\[\]\\]/);
    expect(out).not.toMatch(/Bcc:/i);
    expect(out.length).toBeLessThanOrEqual(60);
    expect(buildPractitionerFrom(evil)).toMatch(/ via Soullab <noreply@soullab\.life>$/);
  });
  it('falls back when nothing is left', () => {
    expect(sanitizeDisplayName('<>@"')).toBe('Your practitioner');
  });
});
