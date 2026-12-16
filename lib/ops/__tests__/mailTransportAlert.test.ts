import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
const mockQuery = jest.fn<(...args: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({ query: (...args: unknown[]) => mockQuery(...args) }));

import { notifyMailTransportDown, resetMailTransportAlertThrottle } from '../mailTransportAlert.server';

const ENV_KEYS = [
  'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER', 'TWILIO_MESSAGING_SERVICE_SID',
  'OPS_ALERT_PHONE', 'OPS_ALERT_SLACK_WEBHOOK_URL',
];
const saved: Record<string, string | undefined> = {};
const alert = { kind: 'provider_auth', providerCode: 'validation_error', purpose: 'auth:email-code' };

describe('mail transport down alert', () => {
  let fetchMock: jest.Mock;
  beforeEach(() => {
    for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
    resetMailTransportAlertThrottle();
    mockQuery.mockReset().mockResolvedValue({ rows: [] });
    fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({ error_code: null }) }));
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

  function configureSms() {
    process.env.TWILIO_ACCOUNT_SID = 'ACfictional';
    process.env.TWILIO_AUTH_TOKEN = 'fictional';
    process.env.TWILIO_FROM_NUMBER = '+15550000001';
    process.env.OPS_ALERT_PHONE = '+15550000002';
  }

  it('says so loudly and never claims delivery when no recipient is configured', async () => {
    const r = await notifyMailTransportDown(alert, 1);
    expect(r.delivered).toBe(false);
    expect(r.sms).toBe('not_configured');
    expect(fetchMock).not.toHaveBeenCalled();
    expect((console.error as jest.Mock).mock.calls.some((c) => String(c[0]).includes('OPS_NOTIFY_NO_RECIPIENT'))).toBe(true);
  });

  it('sends one content-free SMS when configured', async () => {
    configureSms();
    const r = await notifyMailTransportDown(alert, 1);
    expect(r.delivered).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const raw = ((fetchMock.mock.calls[0] as unknown[])[1] as { body: string }).body;
    const text = new URLSearchParams(raw).get('Body') ?? '';
    expect(text).toContain('EMAIL TRANSPORT DOWN');
    expect(text).not.toMatch(/[\w.]+@[\w.]+/);
  });

  it('pages once per kind inside the window, again after it', async () => {
    configureSms();
    await notifyMailTransportDown(alert, 1);
    const second = await notifyMailTransportDown(alert, 2);
    expect(second.throttled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await notifyMailTransportDown(alert, 1 + 6 * 60 * 60 * 1000 + 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a different kind is not throttled by another', async () => {
    configureSms();
    await notifyMailTransportDown(alert, 1);
    await notifyMailTransportDown({ ...alert, kind: 'quota_exceeded' }, 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a by-design scope refusal says so, and never claims email is down', async () => {
    configureSms();
    const r = await notifyMailTransportDown(
      { kind: 'provider_config', providerCode: 'smtp_scope_refused', purpose: 'invite:team' }, 1,
    );
    expect(r.delivered).toBe(true);
    const raw = ((fetchMock.mock.calls[0] as unknown[])[1] as { body: string }).body;
    const text = new URLSearchParams(raw).get('Body') ?? '';
    expect(text).toContain('EMAIL REFUSED BY DESIGN');
    expect(text).toContain('purpose=invite:team');
    expect(text).toContain('Sign-in email is not affected');
    expect(text).not.toContain('TRANSPORT DOWN');
    expect(text).not.toContain('failing for everyone');
    expect(text).not.toMatch(/[\w.]+@[\w.]+/);
  });

  it('a by-design refusal cannot silence a real provider_config outage page', async () => {
    configureSms();
    await notifyMailTransportDown(
      { kind: 'provider_config', providerCode: 'smtp_scope_refused', purpose: 'invite:team' }, 1,
    );
    const real = await notifyMailTransportDown(
      { kind: 'provider_config', providerCode: 'smtp_auth_failed', purpose: 'auth:email-code' }, 2,
    );
    expect(real.throttled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const raw = ((fetchMock.mock.calls[1] as unknown[])[1] as { body: string }).body;
    expect(new URLSearchParams(raw).get('Body')).toContain('EMAIL TRANSPORT DOWN');
  });

  it('a refused sign-in code is a real outage: full TRANSPORT DOWN page, never "by design"', async () => {
    configureSms();
    await notifyMailTransportDown(
      { kind: 'provider_config', providerCode: 'smtp_scope_refused', purpose: 'invite:team' }, 1,
    );
    const signIn = await notifyMailTransportDown(
      { kind: 'provider_config', providerCode: 'smtp_scope_refused', purpose: 'auth:email-code' }, 2,
    );
    expect(signIn.throttled).toBe(false);
    const raw = ((fetchMock.mock.calls[1] as unknown[])[1] as { body: string }).body;
    const text = new URLSearchParams(raw).get('Body') ?? '';
    expect(text).toContain('EMAIL TRANSPORT DOWN');
    expect(text).not.toContain('BY DESIGN');
  });

  it('repeated by-design refusals page once per window', async () => {
    configureSms();
    const refusal = { kind: 'provider_config', providerCode: 'smtp_scope_refused', purpose: 'invite:team' };
    await notifyMailTransportDown(refusal, 1);
    const again = await notifyMailTransportDown(refusal, 2);
    expect(again.throttled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never throws when the provider call fails', async () => {
    configureSms();
    fetchMock.mockImplementation(async () => { throw new Error('network'); });
    const r = await notifyMailTransportDown(alert, 1);
    expect(r.delivered).toBe(false);
    expect(r.sms).toBe('failed');
  });

  it('posts to the private #ops-alerts channel as MAIA when it exists, with no @mention', async () => {
    mockQuery.mockReset()
      .mockResolvedValueOnce({ rows: [{ id: 'chan-1', created_by: 'owner-1' }] })
      .mockResolvedValueOnce({ rows: [] });
    const r = await notifyMailTransportDown(alert, 1);
    expect(r.channel).toBe('sent');
    expect(r.delivered).toBe(true);
    const insert = mockQuery.mock.calls[1] as unknown[];
    expect(String(insert[0])).toContain("'maia'");
    const params = insert[1] as string[];
    expect(params[0]).toBe('chan-1');
    expect(params[2]).toContain('EMAIL TRANSPORT DOWN');
    expect(params[2]).not.toContain('@');
  });

  it('is not_configured, and says so, when #ops-alerts does not exist', async () => {
    const r = await notifyMailTransportDown(alert, 1);
    expect(r.channel).toBe('not_configured');
    expect(r.delivered).toBe(false);
  });

  it('a channel failure never throws and does not block the other paths', async () => {
    configureSms();
    mockQuery.mockReset().mockRejectedValue(new Error('db down'));
    const r = await notifyMailTransportDown(alert, 1);
    expect(r.channel).toBe('failed');
    expect(r.sms).toBe('sent');
    expect(r.delivered).toBe(true);
  });
});
