/**
 * Voice turn events — content-free speak-mode diagnostics kept past a deploy
 * (founder direction 2026-12-13; table: voice_turn_events).
 *
 * Only what can attribute a turn ending is kept: the event name, a coarse platform family,
 * and metadata reduced to finite numbers, booleans, nulls, and short code words under an
 * allowlisted set of keys. Free text of any kind (errors, paths, words) is dropped here,
 * whatever the client sends.
 */

export const VOICE_TURN_EVENTS_RETENTION_DAYS = 30;

/** Keys whose string values are code words (enums), never member expression. */
const CODE_KEYS = new Set([
  'reason', 'source', 'trigger', 'sendTrigger', 'floorControlMode', 'conversationalSpace',
  'listeningMode', 'errorName', 'where', 'status', 'current', 'dedupKind', 'code', 'cause', 'mode',
]);
const CODE_WORD = /^[A-Za-z0-9_.:-]{1,40}$/;

/**
 * Every key name that may be kept (security review 2026-12-14): a key name is chosen by the
 * client, so a pattern alone would let words ride in key names. These are the keys the
 * voice paths send today; anything else is dropped. Add a key here, in review, to keep it.
 */
const ALLOWED_KEYS = new Set([
  ...CODE_KEYS,
  'analyserVoiceAfterRecognition', 'analyserVoiceAgeMs', 'androidWebChrome', 'armedByFinal', 'armedByInterim',
  'attempt', 'attempts', 'audioTracks', 'bytes', 'charCount', 'chars', 'charsHeld', 'committedCharCount',
  'cycleCount', 'delayMs', 'delivered', 'deltaCharCount', 'durationMs', 'effectiveCommitCharCount', 'epoch',
  'epochAgeMs', 'failures', 'finalCharCount', 'firstFinalInEpoch', 'firstResultInEpoch', 'frozenForSize',
  'inputSuppressed', 'interimCharCount', 'isFinal', 'learnedPauseSamples', 'learnedSilenceMs', 'level', 'limit',
  'maiaSpeaking', 'matchCount', 'maxMs', 'msSinceCommit', 'msSinceEpochEnd', 'msSinceLastFinal',
  'msSinceLastInterim', 'msSinceLastSend', 'named', 'overlapChars', 'overlapRatio', 'pauseMs',
  'precedingEpochTailChars', 'processing', 'reasonCode', 'recognizerQuietMs', 'recoverable', 'remainingMs',
  'resultCount', 'resultIndex', 'safariInterimPromoted', 'samples', 'silentForMs', 'similarity', 'stage',
  'subsumedInterimCharCount', 'timerAgeMs', 'timerDeadlineMs', 'transcriptLength', 'turnCommitId',
  'turnSilenceMs', 'willCommit',
]);

/** Most rows one member may add in an hour; past it, events are dropped until the hour
 *  rolls. A soft ceiling: concurrent requests can overshoot by as many as are in flight. */
export const VOICE_TURN_EVENTS_HOURLY_CAP = 600;
const MAX_KEYS = 48;

export type ContentFreeValue = number | boolean | string | null;

export function contentFreeMetadata(input: unknown): Record<string, ContentFreeValue> {
  const out: Record<string, ContentFreeValue> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_KEYS) break;
    if (!ALLOWED_KEYS.has(key)) continue;
    if (value === null || typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'string' && CODE_KEYS.has(key) && CODE_WORD.test(value)) out[key] = value;
  }
  return out;
}

/** A coarse device-and-browser family from the user agent; the agent itself is never kept. */
export function coarsePlatform(userAgent: string | null | undefined): string {
  const ua = String(userAgent || '');
  if (!ua) return 'unknown';
  const device = /iPhone|iPod/.test(ua) ? 'ios'
    : /iPad/.test(ua) ? 'ipad'
    : /Android/.test(ua) ? 'android'
    : /Macintosh|Mac OS X/.test(ua) ? 'mac'
    : /Windows/.test(ua) ? 'windows'
    : /Linux|CrOS/.test(ua) ? 'linux' : 'other';
  const browser = /Edg\//.test(ua) ? 'edge'
    : /Firefox\/|FxiOS/.test(ua) ? 'firefox'
    : /CriOS|Chrome\//.test(ua) ? 'chrome'
    : /Safari\//.test(ua) ? 'safari'
    : /AppleWebKit/.test(ua) ? 'webview' : 'other';
  return `${device}-${browser}`;
}

export type VoiceTurnQuery = (sql: string, values: unknown[]) => Promise<unknown>;

/**
 * Store one event; never throws. About one write in fifty also prunes rows past retention,
 * so the table bounds itself without a separate job.
 */
export async function recordVoiceTurnEvent(
  run: VoiceTurnQuery,
  entry: { event: string; memberId: string | null; userAgent: string | null; metadata: unknown },
  random: () => number = Math.random,
): Promise<void> {
  try {
    if (!/^[a-z0-9_]{1,64}$/.test(entry.event)) return;
    // Signed-in members only: no verified member, no row.
    if (!entry.memberId) return;
    // One statement inserts only while the member is under the hourly cap.
    await run(
      `INSERT INTO voice_turn_events (member_id, event, platform, metadata)
       SELECT $1, $2, $3, $4::jsonb
       WHERE (SELECT count(*) FROM voice_turn_events
              WHERE member_id = $1 AND created_at > now() - interval '1 hour') < $5`,
      [entry.memberId, entry.event, coarsePlatform(entry.userAgent), JSON.stringify(contentFreeMetadata(entry.metadata)), VOICE_TURN_EVENTS_HOURLY_CAP],
    );
    if (random() < 0.02) {
      await run(
        `DELETE FROM voice_turn_events WHERE created_at < now() - ($1::int * interval '1 day')`,
        [VOICE_TURN_EVENTS_RETENTION_DAYS],
      );
    }
  } catch {
    // Telemetry never affects the member's conversation.
  }
}
