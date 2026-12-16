/**
 * Scripted synthetic meeting, end to end (brief §5). One event stream exercises the whole
 * arc; a second team's meeting runs alongside to prove isolation. Every person, document and
 * line is invented. MAIA is a deterministic stub, so model cost and latency are NOT measured
 * here; the trace records only the harness's own orchestration time.
 */
import { describe, expect, it } from '@jest/globals';

import { createMeeting, applyEvent, handoffProposals, maiaAttending, privateThread, runScript, sharedView } from '../meeting';
import type { CognitionRequest, MeetingEvent } from '../types';
import { consent, fullConsent, loadSetup, StubCognition, turn } from './helpers';

const A = loadSetup('meeting-a');
const B = loadSetup('meeting-b');
const [ADA, BRAM, CLEO, DOV] = A.participants.map((p) => p.id);

/** The stub answers from the brief when asked about it, citing the attached material. */
const answer = (req: CognitionRequest) => /brief|campaign/i.test(req.addressedText)
  ? { text: 'The brief describes three short films for a spring launch.', citations: ['mat-a-brief'] }
  : { text: `Reflecting back: ${req.addressedText}`, citations: [] };

const SCRIPT: MeetingEvent[] = [
  ...fullConsent(A),
  { type: 'set_mode', at: 2, actorId: ADA, mode: 'companion' },
  turn(ADA, 'Welcome. Today: the Harbor Lantern launch.', { at: 10, turnId: 'a-t1' }),
  turn(BRAM, 'What does the campaign brief commit us to?', { addressed: true, at: 11, turnId: 'a-t2' }),
  { type: 'deliver', at: 12 },
  turn(CLEO, 'MAIA, can you list every dependency?', { addressed: true, at: 13, turnId: 'a-t3' }),
  turn(DOV, 'Hold on, I want to add the booking feature first.', { at: 14, turnId: 'a-t4' }),
  { type: 'deliver', at: 14.5 }, // too late: a-t4 interrupted it (refused: nothing_pending)
  { type: 'correct_speaker', at: 15, actorId: ADA, turnId: 'a-t4', speakerId: CLEO },
  { type: 'confirm_speaker', at: 16, actorId: CLEO, turnId: 'a-t4' },
  { type: 'stop', at: 17, actorId: BRAM },
  turn(BRAM, 'While MAIA is paused: budget is tight.', { addressed: true, at: 18, turnId: 'a-t5' }),
  { type: 'resume', at: 19, actorId: BRAM }, // the person who paused lifts it
  { type: 'reflect', at: 20, actorId: CLEO, artifactId: 'a-hr1', text: 'I will draft the production schedule by Friday.' },
  { type: 'accept', at: 21, actorId: ADA, artifactId: 'a-hr1', kind: 'commitment', resultId: 'a-ar1' },
  { type: 'accept', at: 22, actorId: DOV, artifactId: 'cand-a-t2', kind: 'insight', resultId: 'a-ar2' },
  consent(DOV, 'maia_attendance', 'revoke', 23),
  turn(DOV, 'DOV-AFTER-REVOKE MAIA, one more thing?', { addressed: true, at: 24, turnId: 'a-t6' }),
  { type: 'end', at: 30, actorId: ADA },
  { type: 'private_ask', at: 31, actorId: BRAM, entryId: 'a-e1', text: 'Help me develop the creative direction that emerged.' },
  { type: 'private_ask', at: 32, actorId: CLEO, entryId: 'a-e2', text: 'Help me turn our decisions into a production plan.' },
  { type: 'share', at: 33, actorId: BRAM, entryId: 'a-e1-maia', artifactId: 'a-shared1' },
];

describe('Synthetic four-person meeting with MAIA (H1 acceptance script)', () => {
  it('runs the whole arc and holds every rule', async () => {
    const cog = new StubCognition(answer);
    const { state, outcomes } = await runScript(A, SCRIPT, cog);
    // Exactly one refusal: the deliver after the interruption.
    expect(outcomes.filter((o) => !o.ok)).toEqual([{ ok: false, refusal: 'nothing_pending' }]);
    expect(outcomes[SCRIPT.findIndex((e) => e.type === 'turn' && e.turnId === 'a-t4')]).toEqual({ ok: true, note: 'pending_reply_interrupted' });

    // Addressed-only, grounded, interrupted, paused.
    expect(cog.requests.map((r) => r.purpose)).toEqual(['meeting_turn', 'meeting_turn', 'private_followup', 'private_followup']);
    const view = sharedView(state, ADA);
    if (!view.ok) throw new Error('view refused');
    const candidates = view.view.artifacts.filter((a) => a.type === 'ai_candidate');
    expect(candidates.find((c) => c.artifactId === 'cand-a-t2')).toMatchObject({ grounding: 'grounded', citations: ['mat-a-brief'] });
    expect(candidates.find((c) => c.artifactId === 'cand-a-t3')).toBeUndefined(); // interrupted by a-t4
    expect(cog.seenText()).not.toContain('While MAIA is paused');

    // Attribution: corrected then confirmed; the words are unchanged.
    expect(view.view.turns.find((t) => t.turnId === 'a-t4')).toMatchObject({ speaker: { participantId: CLEO, status: 'confirmed' }, text: 'Hold on, I want to add the booking feature first.' });

    // Accepted recognitions came from humans; the commitment became a proposal only.
    expect(view.view.artifacts.filter((a) => a.type === 'accepted_recognition').map((a) => a.type === 'accepted_recognition' && a.acceptedBy)).toEqual([ADA, DOV]);
    const handoff = handoffProposals(state, CLEO);
    expect(handoff.ok && handoff.proposals).toEqual([{ proposalId: 'handoff-a-ar1', fromArtifactId: 'a-ar1', text: 'I will draft the production schedule by Friday.', status: 'awaiting_human_approval', target: null }]);

    // Revocation: MAIA left; nothing after reached her.
    expect(maiaAttending(state)).toBe(false);
    expect(cog.seenText()).not.toContain('DOV-AFTER-REVOKE');

    // Private follow-ups are private; the one share is attributed to its author.
    expect(privateThread(state, CLEO, BRAM)).toEqual({ ok: false, refusal: 'not_owner' });
    const shared = view.view.artifacts.find((a) => a.artifactId === 'a-shared1');
    expect(shared).toMatchObject({ type: 'ai_candidate', sharedBy: BRAM, label: 'MAIA candidate (provisional)' });
    expect(JSON.stringify(view.view)).not.toContain('production plan');

    // Every event is in the trace, with the harness's own time.
    expect(state.trace).toHaveLength(SCRIPT.length);
    const ms = state.trace.map((t) => t.orchestrationMs);
    expect(ms.every((x) => x >= 0)).toBe(true);
    expect(state.trace.every((t) => t.cognitionMs >= 0)).toBe(true);
    expect(state.trace.find((t) => t.type === 'correct_speaker')).toMatchObject({ actorId: ADA, subjectId: 'a-t4' });
    // eslint-disable-next-line no-console
    console.log(`H1 orchestration (stub cognition, not model latency): events=${ms.length} total_ms=${ms.reduce((a, b) => a + b, 0).toFixed(2)} max_ms=${Math.max(...ms).toFixed(2)}`);
  });

  it("keeps team B's meeting, run alongside, fully apart", async () => {
    const cogA = new StubCognition(answer);
    const cogB = new StubCognition();
    const a = createMeeting(A);
    const b = createMeeting(B);
    const bEvents: MeetingEvent[] = [...fullConsent(B), { type: 'set_mode', at: 2, actorId: 'b-esme', mode: 'companion' }, turn('b-finn', 'MAIA, what is our plan?', { addressed: true, at: 11 }), { type: 'deliver', at: 12 }];
    for (let i = 0; i < Math.max(SCRIPT.length, bEvents.length); i++) {
      if (SCRIPT[i]) await applyEvent(a, SCRIPT[i], cogA);
      if (bEvents[i]) await applyEvent(b, bEvents[i], cogB);
    }
    expect(cogA.seenText()).not.toMatch(/TEAM-B-ONLY|Orchard/);
    expect(cogB.seenText()).not.toMatch(/TEAM-A-ONLY|Harbor|Lantern/);
    expect(sharedView(b, ADA)).toEqual({ ok: false, refusal: 'unknown_participant' });
    expect(privateThread(a, 'b-finn', BRAM)).toEqual({ ok: false, refusal: 'unknown_participant' });
  });
});
