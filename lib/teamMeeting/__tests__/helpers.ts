/** Shared helpers for the team meeting harness tests. Synthetic data only. */
import { readFileSync } from 'fs';
import path from 'path';

import type { CognitionReply, CognitionRequest, MeetingConsentPurpose, MeetingEvent, MeetingSetup } from '../types';
import type { MeetingCognition } from '../meeting';

const FIXTURES = path.join(__dirname, '../../../tests/fixtures/team-meeting');

export function loadSetup(name: 'meeting-a' | 'meeting-b'): MeetingSetup {
  return JSON.parse(readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8'));
}

/** Deterministic stand-in for MAIA. Records every request so tests can see what MAIA saw. */
export class StubCognition implements MeetingCognition {
  readonly requests: CognitionRequest[] = [];
  constructor(private readonly reply: (req: CognitionRequest) => CognitionReply = (req) => ({
    text: `Candidate reply to: ${req.addressedText}`,
    citations: [],
  })) {}
  async respond(req: CognitionRequest): Promise<CognitionReply> {
    this.requests.push(JSON.parse(JSON.stringify(req)));
    return this.reply(req);
  }
  /** Every piece of text MAIA has been shown, across all requests. */
  seenText(): string {
    return this.requests
      .map((r) => [r.addressedText, ...r.context.turns.map((t) => t.text), ...r.context.materials.map((m) => m.text), ...(r.context.ownThread ?? []).map((e) => e.text)].join('\n'))
      .join('\n');
  }
}

let seq = 0;
export const nextId = (prefix: string) => `${prefix}-${++seq}`;

export function consent(participantId: string, purpose: MeetingConsentPurpose, action: 'grant' | 'refuse' | 'revoke' = 'grant', at = 1): MeetingEvent {
  return { type: 'consent', at, eventId: nextId('ce'), participantId, purpose, action };
}

/** join + maia_attendance + retain_transcript + share_artifact for everyone. */
export function fullConsent(setup: MeetingSetup, at = 1): MeetingEvent[] {
  return setup.participants.flatMap((p) => (['join', 'maia_attendance', 'retain_transcript', 'share_artifact'] as const).map((purpose) => consent(p.id, purpose, 'grant', at)));
}

export function turn(claimedSpeakerId: string, text: string, opts: { addressed?: boolean; at?: number; turnId?: string } = {}): MeetingEvent {
  return { type: 'turn', at: opts.at ?? 10, turnId: opts.turnId ?? nextId('t'), claimedSpeakerId, text, ...(opts.addressed ? { addressedTo: 'maia' as const } : {}) };
}
