/**
 * Class A acceptance negative controls for TEAM-MEETING-H1 (PR #2551 at 858ad729, owner
 * record #1895). Synthetic only; MAIA is a stub; no source file is changed by this file.
 *
 * Three kinds of test, and the difference matters when reading the result:
 *
 *   it(...)       CONTROL. Holds at 858ad729 and must keep holding after any fix. It proves
 *                 the neighbouring containment works, so a defect below is attributed to
 *                 one channel and not to the harness at large.
 *
 *   it('DEFECT …')  States the REQUIRED behaviour. Each of these failed at 858ad729 and
 *                 passes since the corrective grant G1–G3 (founder approval 2026-12-05).
 *                 The name is kept so the finding it pins stays traceable.
 *
 *   it('CHARACTERIZATION …')  Pins what the placeholder does today where NO rule is
 *                 ratified. It is not a requirement and must be re-decided, not defended,
 *                 when the group-consent and review-grant design is ruled (#1895).
 */
import { describe, expect, it } from '@jest/globals';

import { ENCOUNTER_CONSENT_PURPOSES } from '@/lib/encounters/consentDecision';

import { excludedFromMaia } from '../consent';
import { applyEvent, createMeeting, maiaAttending, maiaListening, privateThread, sharedView, type MeetingCognition, type MeetingState } from '../meeting';
import { MEETING_CONSENT_PURPOSES, type CognitionReply, type CognitionRequest, type EventOutcome, type MeetingEvent } from '../types';
import { consent, fullConsent, loadSetup, nextId, StubCognition, turn } from './helpers';


const A = loadSetup('meeting-a');
const [ADA, BRAM, CLEO, DOV] = A.participants.map((p) => p.id);

async function run(state: MeetingState, events: MeetingEvent[], cog: MeetingCognition): Promise<EventOutcome[]> {
  const out: EventOutcome[] = [];
  for (const e of events) out.push(await applyEvent(state, e, cog));
  return out;
}

async function companionMeeting(cog = new StubCognition(), consents = fullConsent(A)) {
  const state = createMeeting(loadSetup('meeting-a'));
  await run(state, [...consents, { type: 'set_mode', at: 2, actorId: ADA, mode: 'companion' }], cog);
  return { state, cog };
}

const withoutConsent = (who: string, purpose: string) => fullConsent(A).filter((e) => !(e.type === 'consent' && e.participantId === who && e.purpose === purpose));

/** Everything the port was handed, in every field, across all requests. */
const everythingSent = (cog: StubCognition) => JSON.stringify(cog.requests);

/** Let queued microtasks and immediates run, without releasing any gated port. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise<void>((r) => setImmediate(r));
}

/** A port that enters, then waits until released. Stands in for a slow or hung model call. */
function gatedPort(inner: StubCognition) {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let entered = 0;
  const port: MeetingCognition = {
    respond: async (req: CognitionRequest): Promise<CognitionReply> => { entered += 1; await gate; return inner.respond(req); },
  };
  return { port, release, entered: () => entered };
}

// ─────────────────────────────────────────────────────────────────────────────
// Concern 1 · consent-excluded content reaching the port as separately addressed text
// ─────────────────────────────────────────────────────────────────────────────

describe('AC-1 · an excluded person\'s words must not reach the port by any field', () => {
  const MARK = 'DOV-EXCLUDED-ADDRESS';
  const refusedRetention = () => [...withoutConsent(DOV, 'retain_transcript'), consent(DOV, 'retain_transcript', 'refuse')];

  it('CONTROL: the person is excluded by the harness\'s own rule while MAIA is still listening', async () => {
    const { state } = await companionMeeting(new StubCognition(), refusedRetention());
    expect(excludedFromMaia(state).has(DOV)).toBe(true);
    expect(maiaListening(state)).toBe(true);
  });

  it('CONTROL: the context channel is already clean (the excluded turn is not among context.turns)', async () => {
    const { state, cog } = await companionMeeting(new StubCognition(), refusedRetention());
    await run(state, [turn(DOV, `MAIA, ${MARK}`, { addressed: true }), turn(BRAM, 'MAIA?', { addressed: true, at: 11 })], cog);
    expect(cog.requests.length).toBeGreaterThanOrEqual(1);
    expect(cog.requests.every((r) => !JSON.stringify(r.context).includes(MARK))).toBe(true);
  });

  it('DEFECT AC-1a: a participant who refused retain_transcript addresses MAIA; nothing of theirs reaches the port', async () => {
    const { state, cog } = await companionMeeting(new StubCognition(), refusedRetention());
    await applyEvent(state, turn(DOV, `MAIA, ${MARK}`, { addressed: true }), cog);
    expect(everythingSent(cog)).not.toContain(MARK);
  });

  it('DEFECT AC-1b: the same after a mid-meeting revocation of retain_transcript', async () => {
    const { state, cog } = await companionMeeting();
    await applyEvent(state, consent(DOV, 'retain_transcript', 'revoke', 9), cog);
    expect(excludedFromMaia(state).has(DOV)).toBe(true);
    await applyEvent(state, turn(DOV, `MAIA, ${MARK}`, { addressed: true }), cog);
    expect(everythingSent(cog)).not.toContain(MARK);
  });

  it('CONTROL: downstream containment holds; the reply never reaches the shared view', async () => {
    const { state, cog } = await companionMeeting(new StubCognition(), refusedRetention());
    await run(state, [turn(DOV, `MAIA, ${MARK}`, { addressed: true }), { type: 'deliver', at: 11 }], cog);
    const view = sharedView(state, ADA);
    expect(view.ok).toBe(true);
    expect(JSON.stringify(view)).not.toContain(MARK);
  });

  it('CONTROL: the private channel refuses an excluded asker before the port is called', async () => {
    const { state, cog } = await companionMeeting(new StubCognition(), refusedRetention());
    await applyEvent(state, { type: 'end', at: 20, actorId: ADA }, cog);
    const out = await applyEvent(state, { type: 'private_ask', at: 21, actorId: DOV, entryId: nextId('e'), text: MARK }, cog);
    expect(out).toEqual({ ok: false, refusal: 'consent_required' });
    expect(everythingSent(cog)).not.toContain(MARK);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Concern 2 · Stop and revocation waiting behind an unfinished cognition request
// ─────────────────────────────────────────────────────────────────────────────

describe('AC-2 · Stop and revocation must not wait for the port', () => {
  it('CONTROL: once the port settles, a queued Stop applies and nothing is deliverable', async () => {
    const cog = new StubCognition();
    const { state } = await companionMeeting(cog);
    const g = gatedPort(cog);
    const asking = applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), g.port);
    await settle();
    expect(g.entered()).toBe(1);
    const stopping = applyEvent(state, { type: 'stop', at: 11, actorId: CLEO }, g.port);
    await settle();
    g.release();
    await asking;
    await stopping;
    expect(state.stopped).toBe(true);
    expect(state.pending).toBeNull();
    expect(await applyEvent(state, { type: 'deliver', at: 12 }, cog)).toEqual({ ok: false, refusal: 'nothing_pending' });
    expect(state.artifacts.filter((a) => a.type === 'ai_candidate')).toHaveLength(0);
  });

  it('DEFECT AC-2a: Stop takes effect while a meeting reply is still in flight', async () => {
    const cog = new StubCognition();
    const { state } = await companionMeeting(cog);
    const g = gatedPort(cog);
    const asking = applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), g.port);
    await settle();
    expect(g.entered()).toBe(1);
    const stopping = applyEvent(state, { type: 'stop', at: 11, actorId: CLEO }, g.port);
    await settle();
    try {
      expect(state.stopped).toBe(true);
    } finally {
      g.release();
      await asking;
      await stopping;
    }
  });

  it('DEFECT AC-2b: a revocation takes effect while a meeting reply is still in flight', async () => {
    const cog = new StubCognition();
    const { state } = await companionMeeting(cog);
    const g = gatedPort(cog);
    const asking = applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), g.port);
    await settle();
    expect(g.entered()).toBe(1);
    const revoking = applyEvent(state, consent(DOV, 'maia_attendance', 'revoke', 11), g.port);
    await settle();
    try {
      expect(maiaAttending(state)).toBe(false);
    } finally {
      g.release();
      await asking;
      await revoking;
    }
  });

  it('DEFECT AC-2c: Stop takes effect while a private follow-up is still in flight', async () => {
    const cog = new StubCognition();
    const { state } = await companionMeeting(cog);
    await applyEvent(state, { type: 'end', at: 20, actorId: ADA }, cog);
    const g = gatedPort(cog);
    const asking = applyEvent(state, { type: 'private_ask', at: 21, actorId: BRAM, entryId: nextId('e'), text: 'q' }, g.port);
    await settle();
    expect(g.entered()).toBe(1);
    const stopping = applyEvent(state, { type: 'stop', at: 22, actorId: CLEO }, g.port);
    await settle();
    try {
      expect(state.stopped).toBe(true);
    } finally {
      g.release();
      await asking;
      await stopping;
    }
  });

  it('DEFECT AC-2d: a private reply that settles after a Stop was sent is not written to the thread', async () => {
    const cog = new StubCognition(() => ({ text: 'LATE-PRIVATE-REPLY', citations: [] }));
    const { state } = await companionMeeting(cog);
    await applyEvent(state, { type: 'end', at: 20, actorId: ADA }, cog);
    const g = gatedPort(cog);
    const asking = applyEvent(state, { type: 'private_ask', at: 21, actorId: BRAM, entryId: nextId('e'), text: 'q' }, g.port);
    await settle();
    expect(g.entered()).toBe(1);
    const stopping = applyEvent(state, { type: 'stop', at: 22, actorId: CLEO }, g.port);
    await settle();
    g.release();
    await asking;
    await stopping;
    expect(JSON.stringify(state.threads[BRAM] ?? [])).not.toContain('LATE-PRIVATE-REPLY');
  });

  it('G3: a Stop submitted before the port is entered means the port is never called', async () => {
    const cog = new StubCognition();
    const { state } = await companionMeeting(cog);
    const asking = applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), cog);
    const stopping = applyEvent(state, { type: 'stop', at: 11, actorId: CLEO }, cog);
    expect(await asking).toEqual({ ok: true, note: 'cognition_interrupted' });
    expect(await stopping).toEqual({ ok: true });
    expect(cog.requests).toHaveLength(0);
    expect(state.trace.slice(-2).map((t) => t.type)).toEqual(['turn', 'stop']);
  });

  it('G3: a Stop from someone outside the meeting interrupts nothing', async () => {
    const cog = new StubCognition();
    const { state } = await companionMeeting(cog);
    const g = gatedPort(cog);
    const asking = applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), g.port);
    await settle();
    const stopping = applyEvent(state, { type: 'stop', at: 11, actorId: 'outsider' }, g.port);
    await settle();
    g.release();
    expect(await asking).toEqual({ ok: true, note: 'reply_pending' });
    expect(await stopping).toEqual({ ok: false, refusal: 'unknown_participant' });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Concern 3 · private replies staying readable after their source consent is withdrawn
// ─────────────────────────────────────────────────────────────────────────────

describe('AC-3 · a private reply does not outlive the consent of its source', () => {
  const MARK = 'DOV-PRIVATE-SOURCE';
  /** A stub that restates what it was shown, as a real reply may paraphrase its sources. */
  const echoing = () => new StubCognition((req) => ({ text: `MAIA on: ${req.context.turns.map((t) => t.text).join(' | ')}`, citations: [] }));

  async function reviewed() {
    const { state, cog } = await companionMeeting(echoing());
    const entryId = nextId('e');
    await run(state, [
      turn(DOV, `${MARK} idea`, { at: 10 }),
      { type: 'end', at: 11, actorId: ADA },
      { type: 'private_ask', at: 12, actorId: BRAM, entryId, text: 'BRAM-OWN-QUESTION' },
    ], cog);
    return { state, cog, entryId };
  }

  const maiaEntries = (state: MeetingState) => {
    const r = privateThread(state, BRAM, BRAM);
    if (!r.ok) throw new Error(`thread refused: ${r.refusal}`);
    return r.entries.filter((e) => e.author === 'maia');
  };

  it('CONTROL: before withdrawal the reply is readable and does carry the source (the probe can see a leak)', async () => {
    const { state } = await reviewed();
    expect(JSON.stringify(maiaEntries(state))).toContain(MARK);
  });

  for (const purpose of ['retain_transcript', 'maia_attendance', 'join'] as const) {
    it(`DEFECT AC-3 (${purpose} revoked): the earlier private reply is no longer readable in the thread`, async () => {
      const { state, cog } = await reviewed();
      await applyEvent(state, consent(DOV, purpose, 'revoke', 13), cog);
      expect(excludedFromMaia(state).has(DOV)).toBe(true);
      expect(JSON.stringify(maiaEntries(state))).not.toContain(MARK);
    });
  }

  it('CONTROL: after withdrawal the reply cannot be shared, and the asker keeps their own words', async () => {
    const { state, cog, entryId } = await reviewed();
    await applyEvent(state, consent(DOV, 'retain_transcript', 'revoke', 13), cog);
    expect(await applyEvent(state, { type: 'share', at: 14, actorId: BRAM, entryId: `${entryId}-maia`, artifactId: nextId('sh') }, cog)).toEqual({ ok: false, refusal: 'consent_required' });
    const r = privateThread(state, BRAM, BRAM);
    expect(r.ok && r.entries.some((e) => e.author === BRAM && e.text === 'BRAM-OWN-QUESTION')).toBe(true);
  });

  it('CONTROL: after withdrawal the shared view no longer carries the source turn', async () => {
    const { state, cog } = await reviewed();
    await applyEvent(state, consent(DOV, 'retain_transcript', 'revoke', 13), cog);
    expect(JSON.stringify(sharedView(state, ADA))).not.toContain(MARK);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Concern 4 · unanimous participation consent vs individually authorized review
// ─────────────────────────────────────────────────────────────────────────────

describe('AC-4 · participation consent and review authorization are different things', () => {
  it('CONTROL: MAIA in the room is gated by unanimity (one missing maia_attendance, no request)', async () => {
    const { state, cog } = await companionMeeting(new StubCognition(), withoutConsent(DOV, 'maia_attendance'));
    await applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), cog);
    expect(maiaAttending(state)).toBe(false);
    expect(cog.requests).toHaveLength(0);
  });

  it('CHARACTERIZATION: no consent purpose expresses a review grant, in the harness or in the Encounter consent law', () => {
    expect((MEETING_CONSENT_PURPOSES as readonly string[]).filter((p) => /review/.test(p))).toEqual([]);
    expect((ENCOUNTER_CONSENT_PURPOSES as readonly string[]).filter((p) => /review/.test(p))).toEqual([]);
  });

  it('CHARACTERIZATION: private review is opened by the asker\'s own participation grants and by no review-specific act', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [turn(DOV, 'DOV-ROOM words', { at: 10 }), { type: 'end', at: 11, actorId: ADA }], cog);
    const out = await applyEvent(state, { type: 'private_ask', at: 12, actorId: BRAM, entryId: nextId('e'), text: 'q' }, cog);
    expect(out).toEqual({ ok: true });
    // Another person's words reached a private review that person never separately authorized.
    expect(everythingSent(cog)).toContain('DOV-ROOM');
  });

  it('CHARACTERIZATION: private review is not unanimous; it continues for others after one person withdraws, without that person\'s words', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [
      turn(DOV, 'DOV-ROOM words', { at: 10 }),
      turn(CLEO, 'CLEO-ROOM words', { at: 10 }),
      { type: 'end', at: 11, actorId: ADA },
      consent(DOV, 'maia_attendance', 'revoke', 12),
    ], cog);
    expect(maiaAttending(state)).toBe(false);
    const out = await applyEvent(state, { type: 'private_ask', at: 13, actorId: BRAM, entryId: nextId('e'), text: 'q' }, cog);
    expect(out).toEqual({ ok: true });
    expect(cog.requests).toHaveLength(1);
    expect(everythingSent(cog)).toContain('CLEO-ROOM');
    expect(everythingSent(cog)).not.toContain('DOV-ROOM');
  });

  it('CHARACTERIZATION: a listed participant who refused join can still read the shared record', async () => {
    const { state, cog } = await companionMeeting(new StubCognition(), [...withoutConsent(DOV, 'join'), consent(DOV, 'join', 'refuse')]);
    await applyEvent(state, turn(BRAM, 'BRAM-ROOM words'), cog);
    const view = sharedView(state, DOV);
    expect(view.ok).toBe(true);
    expect(JSON.stringify(view)).toContain('BRAM-ROOM');
  });
});
