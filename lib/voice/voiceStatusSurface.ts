/**
 * What the parent (OracleConversation) does with a status reported by
 * ContinuousConversation. ContinuousConversation is mounted sr-only, so this is the
 * only place a voice condition reaches the member.
 *
 * Rows that existed before this module are preserved exactly; the stand-down row is new
 * (an inactivity stand-down used to end in a silent "Tap to Speak").
 */
export interface VoiceStatusInput {
  level: 'info' | 'warning' | 'error';
  cause: string;
  recoverable: boolean;
  /** A tap is waiting on "Preparing to listen…". */
  tapPending: boolean;
}

export interface VoiceStatusSurface {
  /** Resolve a pending tap: 'not_started' (info) or 'failed'. null = leave as is. */
  resolveTap: 'not_started' | 'failed' | null;
  /** Show the message as the note under the button. */
  note: boolean;
  /** Toast: none, or the prominent 9 s one. */
  toast: 'none' | 'prominent';
  /** Leave hands-free. */
  handsFreeOff: boolean;
  /** The bounded-reconnect path (toast + show activating, hands-free kept). */
  reconnecting: boolean;
}

/** Expected stand-downs that are info-level but must still leave a visible note. */
const VISIBLE_INFO_CAUSES = new Set(['LISTENING_STOOD_DOWN']);

export function surfaceForVoiceStatus(input: VoiceStatusInput): VoiceStatusSurface {
  const { level, cause, recoverable, tapPending } = input;

  if (level === 'info') {
    const visible = tapPending || VISIBLE_INFO_CAUSES.has(cause);
    return {
      resolveTap: visible ? 'not_started' : null,
      note: visible,
      toast: 'none',
      handsFreeOff: false,
      reconnecting: false,
    };
  }

  // A bounded automatic reconnect is not a decision to leave hands-free.
  if (cause === 'VOICE_RECONNECTING_AFTER_GAP' && recoverable) {
    return {
      resolveTap: tapPending ? 'failed' : null,
      note: tapPending,
      toast: 'prominent',
      handsFreeOff: false,
      reconnecting: true,
    };
  }

  // Every other non-info status is something the member must see. Toasts are not a visible
  // surface (no <Toaster> is mounted), so the note under the button is set and the request is
  // resolved as 'failed' WHETHER OR NOT a tap is pending: the refusal can arrive after a pending
  // tap was already cleared by an early onstart.
  return {
    resolveTap: 'failed',
    note: true,
    toast: 'prominent',
    handsFreeOff: true,
    reconnecting: false,
  };
}

export type MicRequestStateName = 'idle' | 'pending' | 'not_started' | 'failed';

/**
 * What a write to the mic-request state should become.
 *
 * An EVENT (voice status) is authoritative and always writes. The speak-tap's own 100 ms
 * branch only describes the moment of the tap, so it may write only while the request is
 * still 'pending': once an event has resolved it (or listening started), a late
 * "MAIA isn't ready to listen yet" must not overwrite the real reason. Null = do not write.
 */
export function nextMicRequestState(
  current: MicRequestStateName,
  proposed: { state: MicRequestStateName; note: string | null },
  source: 'event' | 'tap',
): { state: MicRequestStateName; note: string | null } | null {
  if (source === 'event') return proposed;
  return current === 'pending' ? proposed : null;
}
