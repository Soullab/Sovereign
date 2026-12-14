import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  VOICE_TURN_EVENTS_HOURLY_CAP,
  VOICE_TURN_EVENTS_RETENTION_DAYS,
  coarsePlatform,
  contentFreeMetadata,
  recordVoiceTurnEvent,
} from '@/lib/voice/voiceTurnEvents';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('voice turn events are content-free (founder direction 2026-12-13)', () => {
  it('keeps counts, timings, booleans and code words, and drops any text', () => {
    const kept = contentFreeMetadata({
      timerDeadlineMs: 3500, willCommit: true, recognizerQuietMs: null, trigger: 'silence_timer',
      source: 'web_silence_timer', conversationalSpace: 'natural',
      // Free text never survives, even under an allowed key or a plausible name.
      reason: 'I was saying something private', transcript: 'and a production', interimText: 'having',
      error: 'NotAllowedError: permission denied', path: '/maia', bad: Number.NaN, inf: Infinity,
      'weird key': 1, nested: { a: 1 }, list: [1, 2],
    });
    expect(kept).toEqual({
      timerDeadlineMs: 3500, willCommit: true, recognizerQuietMs: null, trigger: 'silence_timer',
      source: 'web_silence_timer', conversationalSpace: 'natural',
    });
    expect(contentFreeMetadata('text')).toEqual({});
    expect(contentFreeMetadata(null)).toEqual({});
  });

  it('records a coarse platform family, never the user agent', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    const macChrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
    const android = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
    const iosApp = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
    expect(coarsePlatform(iphone)).toBe('ios-safari');
    expect(coarsePlatform(macChrome)).toBe('mac-chrome');
    expect(coarsePlatform(android)).toBe('android-chrome');
    expect(coarsePlatform(iosApp)).toBe('ios-webview');
    expect(coarsePlatform(null)).toBe('unknown');
  });

  it('writes one row with cleaned metadata, prunes past retention, and never throws', async () => {
    const calls: { sql: string; values: unknown[] }[] = [];
    const run = async (sql: string, values: unknown[]) => { calls.push({ sql, values }); };
    await recordVoiceTurnEvent(run, { event: 'voice_silence_timer_fired', memberId: 'm-1', userAgent: null,
      metadata: { timerDeadlineMs: 3500, transcript: 'words' } }, () => 0);
    expect(calls[0].sql).toContain('INSERT INTO voice_turn_events');
    expect(calls[0].values).toEqual(['m-1', 'voice_silence_timer_fired', 'unknown', '{"timerDeadlineMs":3500}', VOICE_TURN_EVENTS_HOURLY_CAP]);
    expect(calls[1].sql).toContain('DELETE FROM voice_turn_events');
    expect(calls[1].values).toEqual([VOICE_TURN_EVENTS_RETENTION_DAYS]);

    await expect(recordVoiceTurnEvent(async () => { throw new Error('db down'); },
      { event: 'voice_turn_committed', memberId: 'm-1', userAgent: null, metadata: {} })).resolves.toBeUndefined();
    const skipped: unknown[] = [];
    await recordVoiceTurnEvent(async (s) => { skipped.push(s); }, { event: 'DROP TABLE', memberId: null, userAgent: null, metadata: {} });
    expect(skipped).toEqual([]);
  });

  it('keys rows only to the signed-in member, and the table cascades with the account', () => {
    const route = read('app/api/telemetry/client/route.ts');
    // Revised 2026-12-14 (security review): the verified member is read once and used for log and row.
    expect(route).toContain('verifiedMemberId = await getMemberIdIfAuthenticated()');
    expect(route).toContain('memberId: verifiedMemberId,');
    const migration = read('database/migrations/20261213000002_voice_turn_events.sql');
    expect(migration).toContain('REFERENCES members(id) ON DELETE CASCADE');
    expect(migration).not.toMatch(/\b(transcript|user_agent|text_content|words)\b\s+text/);
  });

  // Security review 2026-12-14 (DreamTeam): signed-in only, capped, key names allowlisted, Sanctuary silent.
  it('writes nothing without a verified member', async () => {
    const calls: unknown[] = [];
    await recordVoiceTurnEvent(async (s) => { calls.push(s); },
      { event: 'voice_turn_committed', memberId: null, userAgent: null, metadata: { timerDeadlineMs: 1 } }, () => 0);
    expect(calls).toEqual([]);
  });

  it('caps each member per hour inside the insert itself', async () => {
    const calls: { sql: string; values: unknown[] }[] = [];
    await recordVoiceTurnEvent(async (sql, values) => { calls.push({ sql, values }); },
      { event: 'voice_turn_committed', memberId: 'm-1', userAgent: null, metadata: {} }, () => 1);
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/WHERE \(SELECT count\(\*\) FROM voice_turn_events\s+WHERE member_id = \$1 AND created_at > now\(\) - interval '1 hour'\) < \$5/);
    expect(VOICE_TURN_EVENTS_HOURLY_CAP).toBeGreaterThan(0);
  });

  it('keeps only allowlisted key names, so words cannot ride in a key', () => {
    expect(contentFreeMetadata({
      timerDeadlineMs: 1, i_was_saying_something_private: true, myPartnerLeftMe: 1, holdingGrief: 2,
    })).toEqual({ timerDeadlineMs: 1 });
  });

  it('sends nothing from the device while Sanctuary is on, and the route drops a Sanctuary event', () => {
    const diag = read('lib/voice/voiceDiagnostics.ts');
    expect(diag).toMatch(/if \(sanctuaryActive\) return;/);
    expect(read('components/OracleConversation.tsx')).toContain('setVoiceDiagnosticsSanctuary(isSanctuary);');
    expect(read('components/voice/MaiaWebRTCConversation.tsx')).toContain('setVoiceDiagnosticsSanctuary(isSanctuary);');
    const route = read('app/api/telemetry/client/route.ts');
    const drop = route.indexOf("meta.conversationalSpace === 'sanctuary'");
    expect(drop).toBeGreaterThan(-1);
    expect(drop).toBeLessThan(route.indexOf("console.log('[client-telemetry]'"));
    expect(route).not.toMatch(/member_id: memberId,/);
  });
});
