/**
 * Tests for the reviewer and security-auditor findings on TEAM-MEETING-H1. Each names the
 * finding it pins. Synthetic only; MAIA is a stub.
 */
import { describe, expect, it } from '@jest/globals';

import { applyEvent, createMeeting, handoffProposals, privateThread, sharedView, type MeetingState } from '../meeting';
import type { CognitionReply, CognitionRequest, EventOutcome, MeetingEvent, MeetingSetup } from '../types';
import { consent, fullConsent, loadSetup, nextId, StubCognition, turn } from './helpers';

const A = loadSetup('meeting-a');
const [ADA, BRAM, CLEO, DOV] = A.participants.map((p) => p.id);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function viewOf(state: MeetingState, viewer: string): any {
  const r = sharedView(state, viewer);
  if (!r.ok) throw new Error(`view refused: ${r.refusal}`);
  return r.view;
}

async function run(state: MeetingState, events: MeetingEvent[], cog: StubCognition): Promise<EventOutcome[]> {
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

describe('Security H1/H2 · acceptance never launders a revoked source', () => {
  it('withdraws a candidate and the recognition accepted from it when an uncited source revokes', async () => {
    const { state, cog } = await companionMeeting();
    const t = nextId('t');
    const ar = nextId('ar');
    await run(state, [turn(DOV, 'DOV-WORDS budget is tight', { at: 10 }), turn(BRAM, 'MAIA, summarize?', { addressed: true, at: 11, turnId: t }), { type: 'deliver', at: 12 }], cog);
    const cand = viewOf(state, ADA).artifacts.find((a: { artifactId: string }) => a.artifactId === `cand-${t}`);
    // H2: derived from every turn MAIA was shown, though the reply cited nothing.
    expect(cand.citations).toEqual([]);
    expect(cand.derivedFromTurnIds).toEqual(expect.arrayContaining([t, state.turns[0].turnId]));

    expect(await applyEvent(state, { type: 'accept', at: 13, actorId: ADA, artifactId: `cand-${t}`, kind: 'commitment', resultId: ar }, cog)).toEqual({ ok: true });
    expect(state.artifacts.find((a) => a.artifactId === ar)).toMatchObject({ sourceType: 'ai_candidate', grounding: 'uncited', withdrawn: false });
    expect(handoffProposals(state, ADA)).toMatchObject({ ok: true, proposals: [{ fromArtifactId: ar }] });

    await applyEvent(state, consent(DOV, 'maia_attendance', 'revoke', 14), cog);
    expect(state.trace[state.trace.length - 1].withdrawnIds?.sort()).toEqual([`cand-${t}`, ar].sort());
    const view = viewOf(state, ADA);
    expect(view.artifacts.map((a: { artifactId: string }) => a.artifactId)).not.toEqual(expect.arrayContaining([`cand-${t}`]));
    expect(view.artifacts.map((a: { artifactId: string }) => a.artifactId)).not.toContain(ar);
    expect(view.withdrawnCount).toBe(2);
    expect(handoffProposals(state, ADA)).toEqual({ ok: true, proposals: [] });
    // Kept and marked, never silently deleted.
    expect(state.artifacts.filter((a) => a.type !== 'human_reflection' && a.withdrawn)).toHaveLength(2);
  });

  it('refuses to accept a candidate twice, or a withdrawn one', async () => {
    const { state, cog } = await companionMeeting();
    const t = nextId('t');
    await run(state, [turn(BRAM, 'MAIA?', { addressed: true, turnId: t }), { type: 'deliver', at: 11 }], cog);
    expect(await applyEvent(state, { type: 'accept', at: 12, actorId: ADA, artifactId: `cand-${t}`, kind: 'insight', resultId: nextId('ar') }, cog)).toEqual({ ok: true });
    expect(await applyEvent(state, { type: 'accept', at: 13, actorId: CLEO, artifactId: `cand-${t}`, kind: 'decision', resultId: nextId('ar') }, cog)).toEqual({ ok: false, refusal: 'not_acceptable' });
  });
});

describe('Security H3 · a reply that comes back stale is dropped', () => {
  it('drops a reply if Stop arrived while the port was working', async () => {
    let state!: MeetingState;
    const cog = new StubCognition(() => {
      // Simulates an out-of-band Stop landing while cognition is in flight.
      state.stopped = true;
      state.epoch += 1;
      return { text: 'late', citations: [] };
    });
    ({ state } = await companionMeeting(cog));
    const out = await applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), cog);
    expect(out).toEqual({ ok: true, note: 'stale_reply_dropped' });
    expect(state.pending).toBeNull();
    expect(await applyEvent(state, { type: 'deliver', at: 11 }, cog)).toEqual({ ok: false, refusal: 'nothing_pending' });
  });

  it('serializes events: a Stop sent while a reply is in flight interrupts it, then applies in order', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const cog = new StubCognition();
    const slow = { respond: async (req: CognitionRequest): Promise<CognitionReply> => { await gate; return cog.respond(req); } };
    const { state } = await companionMeeting(cog);
    const asking = applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), slow);
    const stopping = applyEvent(state, { type: 'stop', at: 11, actorId: CLEO }, slow);
    release();
    // G3 (acceptance review, 2026-12-05): a Stop already queued cuts the port wait short.
    expect(await asking).toEqual({ ok: true, note: 'cognition_interrupted' });
    expect(await stopping).toEqual({ ok: true });
    expect(state.pending).toBeNull();
    expect(state.trace.slice(-2).map((t) => t.type)).toEqual(['turn', 'stop']);
  });
});

describe('Security H4 · a private reply derived from a revoked source cannot be shared', () => {
  it('refuses the share and hides that reply from MAIA afterwards', async () => {
    const { state, cog } = await companionMeeting();
    const e1 = nextId('e');
    await run(state, [turn(DOV, 'DOV-PRIVATE-SOURCE idea', { at: 10 }), { type: 'end', at: 11, actorId: ADA }, { type: 'private_ask', at: 12, actorId: BRAM, entryId: e1, text: 'expand on that' }], cog);
    expect(cog.seenText()).toContain('DOV-PRIVATE-SOURCE');
    await applyEvent(state, consent(DOV, 'retain_transcript', 'revoke', 13), cog);
    expect(await applyEvent(state, { type: 'share', at: 14, actorId: BRAM, entryId: `${e1}-maia`, artifactId: nextId('sh') }, cog)).toEqual({ ok: false, refusal: 'consent_required' });

    const before = cog.requests.length;
    await applyEvent(state, { type: 'private_ask', at: 15, actorId: BRAM, entryId: nextId('e'), text: 'again' }, cog);
    const own = cog.requests[before].context.ownThread ?? [];
    expect(own.some((x) => x.author === 'maia')).toBe(false);
    expect(JSON.stringify(cog.requests[before])).not.toContain('DOV-PRIVATE-SOURCE');
  });

  it('answers not_owner alike for another person\'s entry and an unknown one', async () => {
    const { state, cog } = await companionMeeting();
    const e1 = nextId('e');
    await run(state, [{ type: 'end', at: 11, actorId: ADA }, { type: 'private_ask', at: 12, actorId: BRAM, entryId: e1, text: 'q' }], cog);
    expect(await applyEvent(state, { type: 'share', at: 13, actorId: CLEO, entryId: e1, artifactId: nextId('sh') }, cog)).toEqual({ ok: false, refusal: 'not_owner' });
    expect(await applyEvent(state, { type: 'share', at: 13, actorId: CLEO, entryId: 'no-such-entry', artifactId: nextId('sh') }, cog)).toEqual({ ok: false, refusal: 'not_owner' });
  });
});

describe('M1 · a mode change discards a reply in flight', () => {
  it('discards on switching to Witness; deliver then has nothing', async () => {
    const { state, cog } = await companionMeeting();
    await applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), cog);
    expect(await applyEvent(state, { type: 'set_mode', at: 11, actorId: ADA, mode: 'witness' }, cog)).toEqual({ ok: true, note: 'pending_reply_discarded' });
    expect(await applyEvent(state, { type: 'deliver', at: 12 }, cog)).toEqual({ ok: false, refusal: 'nothing_pending' });
  });
});

describe('M2 · only the claimant or the host corrects attribution', () => {
  it('lets the host correct, refuses a third participant', async () => {
    const { state, cog } = await companionMeeting();
    const t = nextId('t');
    await applyEvent(state, turn(BRAM, 'words', { turnId: t }), cog);
    expect(await applyEvent(state, { type: 'correct_speaker', at: 11, actorId: CLEO, turnId: t, speakerId: CLEO }, cog)).toEqual({ ok: false, refusal: 'not_permitted' });
    expect(await applyEvent(state, { type: 'correct_speaker', at: 12, actorId: ADA, turnId: t, speakerId: CLEO }, cog)).toEqual({ ok: true });
  });
});

describe('M3 · retain_transcript governs what stays', () => {
  it('keeps a decliner\'s turns from MAIA during the meeting', async () => {
    const { state, cog } = await companionMeeting(new StubCognition(), [...withoutConsent(DOV, 'retain_transcript'), consent(DOV, 'retain_transcript', 'refuse')]);
    await run(state, [turn(DOV, 'DOV-NOT-RETAINED words'), turn(BRAM, 'MAIA?', { addressed: true, at: 11 })], cog);
    expect(cog.requests).toHaveLength(1);
    expect(cog.seenText()).not.toContain('DOV-NOT-RETAINED');
  });

  it('at end, withdraws what derives from someone who never granted retention, and drops their turns', async () => {
    const { state, cog } = await companionMeeting(new StubCognition(), withoutConsent(DOV, 'retain_transcript'));
    const t = nextId('t');
    await run(state, [turn(DOV, 'DOV-UNDECIDED words'), turn(BRAM, 'MAIA?', { addressed: true, at: 11, turnId: t }), { type: 'deliver', at: 12 }], cog);
    expect(viewOf(state, ADA).artifacts.some((a: { artifactId: string }) => a.artifactId === `cand-${t}`)).toBe(true);
    await applyEvent(state, { type: 'end', at: 13, actorId: ADA }, cog);
    expect(state.trace[state.trace.length - 1].withdrawnIds).toEqual([`cand-${t}`]);
    const view = viewOf(state, ADA);
    expect(view.artifacts.some((a: { artifactId: string }) => a.artifactId === `cand-${t}`)).toBe(false);
    expect(JSON.stringify(view)).not.toContain('DOV-UNDECIDED');
  });
});

describe('M5 · Stop holds after the meeting', () => {
  it('refuses a private follow-up while MAIA is stopped', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [{ type: 'stop', at: 10, actorId: BRAM }, { type: 'end', at: 11, actorId: ADA }], cog);
    expect(await applyEvent(state, { type: 'private_ask', at: 12, actorId: BRAM, entryId: nextId('e'), text: 'q' }, cog)).toEqual({ ok: false, refusal: 'stopped' });
    expect(cog.requests).toHaveLength(0);
  });
});

describe('Grounding means attached materials (rule 9)', () => {
  const cases: Array<[string[], string]> = [[['mat-a-brief'], 'grounded'], [['T'], 'uncited'], [['T', 'mat-a-brief'], 'grounded'], [['mat-a-brief', 'mat-b-brief'], 'ungrounded'], [[], 'uncited']];
  it.each(cases)('citations %j → %s', async (cites, expected) => {
    const t0 = nextId('t');
    const cog = new StubCognition(() => ({ text: 'r', citations: cites.map((c) => (c === 'T' ? t0 : c)) }));
    const { state } = await companionMeeting(cog);
    const t = nextId('t');
    await run(state, [turn(CLEO, 'context', { turnId: t0 }), turn(BRAM, 'MAIA?', { addressed: true, at: 11, turnId: t }), { type: 'deliver', at: 12 }], cog);
    expect(viewOf(state, ADA).artifacts.find((a: { artifactId: string }) => a.artifactId === `cand-${t}`).grounding).toBe(expected);
  });
});

describe('Port failures and malformed replies', () => {
  it('records cognition_failed, leaves nothing pending, and times the port separately', async () => {
    const cog = new StubCognition(() => { throw new Error('model down'); });
    const { state } = await companionMeeting(cog);
    expect(await applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), cog)).toEqual({ ok: true, note: 'cognition_failed' });
    expect(state.pending).toBeNull();
    const last = state.trace[state.trace.length - 1];
    expect(typeof last.cognitionMs).toBe('number');
    expect(typeof last.orchestrationMs).toBe('number');
  });

  it('treats a reply with non-string citations as a failure', async () => {
    const cog = new StubCognition(() => ({ text: 'x', citations: [42 as unknown as string] }));
    const { state } = await companionMeeting(cog);
    expect(await applyEvent(state, turn(BRAM, 'MAIA?', { addressed: true }), cog)).toEqual({ ok: true, note: 'cognition_failed' });
  });
});

describe('Input validation', () => {
  const base = loadSetup('meeting-a');
  const variants: Array<[string, (s: MeetingSetup) => void]> = [
    ['no participants', (s) => { s.participants = []; }],
    ['duplicate participant ids', (s) => { s.participants[1].id = s.participants[0].id; }],
    ['a participant named maia', (s) => { s.participants[1].id = 'MAIA'; }],
    ['no host', (s) => { s.participants.forEach((p) => { p.isHost = false; }); }],
    ['duplicate material ids', (s) => { s.materials[1].id = s.materials[0].id; }],
    ['an unsafe id', (s) => { s.participants[2].id = '../x'; }],
  ];
  it.each(variants)('refuses a setup with %s', (_name, mutate) => {
    const s: MeetingSetup = JSON.parse(JSON.stringify(base));
    mutate(s);
    expect(() => createMeeting(s)).toThrow(/invalid_setup/);
  });

  it('refuses an unknown event, an invalid consent purpose, and reserved artifact ids', async () => {
    const { state, cog } = await companionMeeting();
    expect(await applyEvent(state, { type: 'teleport', at: 1 } as unknown as MeetingEvent, cog)).toEqual({ ok: false, refusal: 'unknown_event' });
    expect(await applyEvent(state, { type: 'consent', at: 1, eventId: nextId('ce'), participantId: BRAM, purpose: 'record_audio', action: 'grant' } as unknown as MeetingEvent, cog)).toEqual({ ok: false, refusal: 'invalid_consent_event' });
    expect(await applyEvent(state, { type: 'reflect', at: 2, actorId: BRAM, artifactId: 'cand-forged', text: 'x' }, cog)).toEqual({ ok: false, refusal: 'duplicate_id' });
    const hr = nextId('hr');
    await applyEvent(state, { type: 'reflect', at: 3, actorId: BRAM, artifactId: hr, text: 'x' }, cog);
    expect(await applyEvent(state, { type: 'accept', at: 4, actorId: ADA, artifactId: hr, kind: 'insight', resultId: 'cand-forged' }, cog)).toEqual({ ok: false, refusal: 'duplicate_id' });
  });

  it('keeps the trace complete, with actor and subject', async () => {
    const { state, cog } = await companionMeeting();
    await applyEvent(state, { type: 'stop', at: 10, actorId: DOV }, cog);
    expect(state.trace[state.trace.length - 1]).toMatchObject({ type: 'stop', actorId: DOV, outcome: 'applied' });
    expect(privateThread(state, DOV, DOV)).toEqual({ ok: true, entries: [], withheldCount: 0 });
  });
});
