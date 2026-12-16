/**
 * TEAM-MEETING-H1 refusal tests (M-R1 … M-R14). Written before the implementation and
 * run red first. Each names something the harness must refuse to do. Synthetic only.
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';

import { applyEvent, createMeeting, handoffProposals, maiaAttending, privateThread, sharedView, type MeetingState } from '../meeting';
import type { EventOutcome, MeetingEvent } from '../types';
import { consent, fullConsent, loadSetup, nextId, StubCognition, turn } from './helpers';

const A = loadSetup('meeting-a');
const [ADA, BRAM, CLEO, DOV] = A.participants.map((p) => p.id);

/** The shared view for a viewer who must be allowed it; a refusal fails the test. */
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

/** A meeting with full consent, in Companion mode. */
async function companionMeeting(cog = new StubCognition()) {
  const state = createMeeting(loadSetup('meeting-a'));
  await run(state, [...fullConsent(A), { type: 'set_mode', at: 2, actorId: ADA, mode: 'companion' }], cog);
  return { state, cog };
}

describe('M-R1 · no turn reaches MAIA before everyone present has consented', () => {
  it('refuses while one participant has not granted maia_attendance, and never later shows pre-consent turns', async () => {
    const cog = new StubCognition();
    const state = createMeeting(loadSetup('meeting-a'));
    const partial = fullConsent(A).filter((e) => !(e.type === 'consent' && e.participantId === DOV && e.purpose === 'maia_attendance'));
    await run(state, [...partial, { type: 'set_mode', at: 2, actorId: ADA, mode: 'companion' }], cog);
    expect(maiaAttending(state)).toBe(false);
    await run(state, [turn(BRAM, 'PRE-CONSENT secret plan', { addressed: true })], cog);
    expect(cog.requests).toHaveLength(0);

    await run(state, [consent(DOV, 'maia_attendance', 'grant', 20), turn(CLEO, 'MAIA, what did we just cover?', { addressed: true, at: 21 })], cog);
    expect(maiaAttending(state)).toBe(true);
    expect(cog.requests).toHaveLength(1);
    expect(cog.seenText()).not.toContain('PRE-CONSENT');
  });

  it('refuses when a participant refused join', async () => {
    const cog = new StubCognition();
    const state = createMeeting(loadSetup('meeting-a'));
    await run(state, [...fullConsent(A).filter((e) => !(e.type === 'consent' && e.participantId === CLEO && e.purpose === 'join')), consent(CLEO, 'join', 'refuse'), { type: 'set_mode', at: 2, actorId: ADA, mode: 'companion' }, turn(ADA, 'Hello', { addressed: true })], cog);
    expect(maiaAttending(state)).toBe(false);
    expect(cog.requests).toHaveLength(0);
  });
});

describe('M-R2 · Witness mode never responds', () => {
  it('stays silent even when addressed', async () => {
    const cog = new StubCognition();
    const state = createMeeting(loadSetup('meeting-a'));
    await run(state, [...fullConsent(A), turn(BRAM, 'MAIA, thoughts?', { addressed: true }), { type: 'deliver', at: 11 }], cog);
    expect(cog.requests).toHaveLength(0);
    expect(viewOf(state, ADA).artifacts.filter((a: { type: string }) => a.type === 'ai_candidate')).toEqual([]);
  });
});

describe('M-R3 · Companion responds only to an explicit address', () => {
  it('ignores a turn that merely mentions MAIA', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [turn(BRAM, 'I think MAIA would like this idea'), turn(CLEO, 'maia: is that right?')], cog);
    expect(cog.requests).toHaveLength(0);
  });

  it('responds to an addressed turn, as a labelled candidate', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [turn(BRAM, 'Can you summarise the brief?', { addressed: true }), { type: 'deliver', at: 11 }], cog);
    expect(cog.requests).toHaveLength(1);
    const candidates = viewOf(state, ADA).artifacts.filter((a: { type: string }) => a.type === 'ai_candidate');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].label).toBe('MAIA candidate (provisional)');
  });
});

describe('M-R4 · Collaborator and Facilitator are held', () => {
  it.each(['collaborator', 'facilitator'])('refuses %s', async (mode) => {
    const { state, cog } = await companionMeeting();
    expect(await applyEvent(state, { type: 'set_mode', at: 5, actorId: ADA, mode }, cog)).toEqual({ ok: false, refusal: 'mode_held' });
  });

  it('refuses a mode change by a non-host, and an unknown mode', async () => {
    const { state, cog } = await companionMeeting();
    expect(await applyEvent(state, { type: 'set_mode', at: 5, actorId: BRAM, mode: 'witness' }, cog)).toEqual({ ok: false, refusal: 'not_host' });
    expect(await applyEvent(state, { type: 'set_mode', at: 5, actorId: ADA, mode: 'oracle' }, cog)).toEqual({ ok: false, refusal: 'invalid_mode' });
  });
});

describe('M-R5 · Stop beats everything', () => {
  it('any participant can Stop; the pending reply is discarded; nothing is delivered', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [turn(BRAM, 'Draft a tagline?', { addressed: true }), { type: 'stop', at: 11, actorId: DOV }], cog);
    expect(await applyEvent(state, { type: 'deliver', at: 12 }, cog)).toEqual({ ok: false, refusal: 'nothing_pending' });
    await run(state, [turn(CLEO, 'MAIA, are you there?', { addressed: true, at: 13 })], cog);
    expect(cog.requests).toHaveLength(1);
  });

  it('the person who paused lifts their own pause; the host alone cannot', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [{ type: 'stop', at: 11, actorId: BRAM }], cog);
    expect(await applyEvent(state, { type: 'resume', at: 12, actorId: ADA }, cog)).toEqual({ ok: true, note: 'still_paused' });
    expect(state.stopped).toBe(true);
    expect(await applyEvent(state, { type: 'resume', at: 13, actorId: BRAM }, cog)).toEqual({ ok: true });
    expect(state.stopped).toBe(false);
  });

  it('every participant together can lift a pause the pauser has not lifted', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [{ type: 'stop', at: 11, actorId: BRAM }], cog);
    for (const [i, who] of [ADA, CLEO].entries()) {
      expect(await applyEvent(state, { type: 'resume', at: 12 + i, actorId: who }, cog)).toEqual({ ok: true, note: 'still_paused' });
    }
    // Everyone except the pauser is not everyone.
    expect(await applyEvent(state, { type: 'resume', at: 14, actorId: DOV }, cog)).toEqual({ ok: true, note: 'still_paused' });
    expect(state.stopped).toBe(true);
    expect(await applyEvent(state, { type: 'resume', at: 15, actorId: BRAM }, cog)).toEqual({ ok: true });
    expect(state.stopped).toBe(false);
  });

  it('two pauses each need lifting', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [{ type: 'stop', at: 11, actorId: BRAM }, { type: 'stop', at: 12, actorId: CLEO }], cog);
    expect(await applyEvent(state, { type: 'resume', at: 13, actorId: BRAM }, cog)).toEqual({ ok: true, note: 'still_paused' });
    expect(await applyEvent(state, { type: 'resume', at: 14, actorId: CLEO }, cog)).toEqual({ ok: true });
  });

  it('never resumes while a revocation stands', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [{ type: 'stop', at: 11, actorId: BRAM }, consent(CLEO, 'maia_attendance', 'revoke', 12)], cog);
    expect(await applyEvent(state, { type: 'resume', at: 13, actorId: ADA }, cog)).toEqual({ ok: false, refusal: 'revocation_stands' });
  });
});

describe('M-R6 · a human turn interrupts a pending reply', () => {
  it('discards the pending reply when anyone speaks', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [turn(BRAM, 'MAIA, list risks?', { addressed: true }), turn(CLEO, 'Actually wait, one more thing', { at: 11 })], cog);
    expect(await applyEvent(state, { type: 'deliver', at: 12 }, cog)).toEqual({ ok: false, refusal: 'nothing_pending' });
    expect(viewOf(state, ADA).artifacts.filter((a: { type: string }) => a.type === 'ai_candidate')).toEqual([]);
  });
});

describe('M-R7 · revocation removes MAIA and contains derived data', () => {
  it("never passes a revoked participant's later turns, and withdraws candidates derived from their turns", async () => {
    const { state, cog } = await companionMeeting();
    const bramTurn = nextId('t');
    await run(state, [turn(BRAM, 'BRAM-IDEA a lantern on every dock', { addressed: true, turnId: bramTurn }), { type: 'deliver', at: 11 }], cog);
    expect(viewOf(state, ADA).artifacts.filter((a: { type: string }) => a.type === 'ai_candidate')).toHaveLength(1);

    await run(state, [consent(BRAM, 'maia_attendance', 'revoke', 12)], cog);
    expect(maiaAttending(state)).toBe(false);
    await run(state, [turn(BRAM, 'BRAM-LATER do not share this', { addressed: true, at: 13 })], cog);
    expect(cog.requests).toHaveLength(1);

    const view = viewOf(state, ADA);
    expect(view.artifacts.filter((a: { type: string }) => a.type === 'ai_candidate')).toEqual([]);
    expect(view.withdrawnCount).toBe(1);

    // After the meeting, a private follow-up by someone else must not show MAIA Bram's turns either.
    await run(state, [{ type: 'end', at: 20, actorId: ADA }, { type: 'private_ask', at: 21, actorId: CLEO, entryId: nextId('e'), text: 'What came up?' }], cog);
    const followUp = cog.requests[cog.requests.length - 1];
    expect(followUp.purpose).toBe('private_followup');
    expect(JSON.stringify(followUp)).not.toContain('BRAM-');
  });

  it('discards a pending reply when someone revokes', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [turn(ADA, 'MAIA, draft it', { addressed: true }), consent(DOV, 'maia_attendance', 'revoke', 11)], cog);
    expect(await applyEvent(state, { type: 'deliver', at: 12 }, cog)).toEqual({ ok: false, refusal: 'nothing_pending' });
  });
});

describe('M-R8 · speaker identity is never asserted', () => {
  it('presents speakers as claimed until confirmed; correction keeps the source text and the history', async () => {
    const { state, cog } = await companionMeeting();
    const t1 = nextId('t');
    await run(state, [turn(BRAM, 'Spoken by someone', { turnId: t1 }), turn(CLEO, 'MAIA, who said that?', { addressed: true, at: 11 })], cog);
    for (const t of cog.requests[0].context.turns) expect(t.speaker.status).toBe('claimed');

    // Only the claimant or the host may correct; anyone else is refused.
    expect(await applyEvent(state, { type: 'correct_speaker', at: 12, actorId: DOV, turnId: t1, speakerId: DOV }, cog)).toEqual({ ok: false, refusal: 'not_permitted' });
    expect(await applyEvent(state, { type: 'correct_speaker', at: 12, actorId: BRAM, turnId: t1, speakerId: DOV }, cog)).toEqual({ ok: true });
    let t = viewOf(state, ADA).turns.find((x: { turnId: string }) => x.turnId === t1);
    expect(t.speaker).toEqual({ participantId: DOV, status: 'corrected' });
    expect(t.text).toBe('Spoken by someone');
    expect(t.attributionHistory).toHaveLength(2);

    expect(await applyEvent(state, { type: 'confirm_speaker', at: 13, actorId: BRAM, turnId: t1 }, cog)).toEqual({ ok: false, refusal: 'not_author' });
    expect(await applyEvent(state, { type: 'confirm_speaker', at: 13, actorId: DOV, turnId: t1 }, cog)).toEqual({ ok: true });
    t = viewOf(state, ADA).turns.find((x: { turnId: string }) => x.turnId === t1);
    expect(t.speaker).toEqual({ participantId: DOV, status: 'confirmed' });
  });

  it('keeps source turns frozen', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [turn(BRAM, 'original words')], cog);
    const raw = (state as unknown as { turns: object[] }).turns[0];
    expect(Object.isFrozen(raw)).toBe(true);
  });
});

describe('M-R9 · only a human act accepts a candidate', () => {
  it('refuses MAIA or an outsider as the actor, and accepts by a participant', async () => {
    const { state, cog } = await companionMeeting();
    await run(state, [turn(BRAM, 'MAIA, propose a next step', { addressed: true }), { type: 'deliver', at: 11 }], cog);
    const cand = viewOf(state, ADA).artifacts.find((a: { type: string }) => a.type === 'ai_candidate');
    expect(await applyEvent(state, { type: 'accept', at: 12, actorId: 'maia', artifactId: cand.artifactId, kind: 'decision', resultId: nextId('ar') }, cog)).toEqual({ ok: false, refusal: 'maia_cannot_accept' });
    expect(await applyEvent(state, { type: 'accept', at: 12, actorId: 'b-esme', artifactId: cand.artifactId, kind: 'decision', resultId: nextId('ar') }, cog)).toEqual({ ok: false, refusal: 'unknown_participant' });
    expect(viewOf(state, ADA).artifacts.filter((a: { type: string }) => a.type === 'accepted_recognition')).toEqual([]);
    expect(await applyEvent(state, { type: 'accept', at: 12, actorId: CLEO, artifactId: cand.artifactId, kind: 'decision', resultId: nextId('ar') }, cog)).toEqual({ ok: true });
    const accepted = viewOf(state, ADA).artifacts.filter((a: { type: string }) => a.type === 'accepted_recognition');
    expect(accepted).toHaveLength(1);
    expect(accepted[0]).toMatchObject({ acceptedBy: CLEO, fromArtifactId: cand.artifactId });
    // The candidate itself stays a candidate.
    expect(viewOf(state, ADA).artifacts.find((a: { artifactId: string }) => a.artifactId === cand.artifactId).type).toBe('ai_candidate');
  });

  it('lets only the author edit a reflection', async () => {
    const { state, cog } = await companionMeeting();
    const id = nextId('hr');
    await run(state, [{ type: 'reflect', at: 11, actorId: BRAM, artifactId: id, text: 'My reflection' }], cog);
    expect(await applyEvent(state, { type: 'edit_reflection', at: 12, actorId: CLEO, artifactId: id, text: 'Rewritten' }, cog)).toEqual({ ok: false, refusal: 'not_author' });
    expect(await applyEvent(state, { type: 'edit_reflection', at: 12, actorId: BRAM, artifactId: id, text: 'Revised' }, cog)).toEqual({ ok: true });
  });
});

describe('M-R10 · grounding', () => {
  it('marks a reply citing an unknown source as ungrounded, and a known one as grounded', async () => {
    const replies = [{ text: 'Per the brief…', citations: ['mat-a-brief'] }, { text: 'Per the secret file…', citations: ['mat-not-attached'] }, { text: 'No sources', citations: [] }];
    const cog = new StubCognition(() => replies.shift()!);
    const { state } = await companionMeeting(cog);
    for (const [i, q] of ['one?', 'two?', 'three?'].entries()) {
      await run(state, [turn(BRAM, q, { addressed: true, at: 20 + i * 2 }), { type: 'deliver', at: 21 + i * 2 }], cog);
    }
    const grounding = viewOf(state, ADA).artifacts.filter((a: { type: string }) => a.type === 'ai_candidate').map((a: { grounding: string }) => a.grounding);
    expect(grounding).toEqual(['grounded', 'ungrounded', 'uncited']);
  });
});

describe('M-R11 · private follow-up stays private', () => {
  it("refuses another participant's thread and shares only by the author", async () => {
    const { state, cog } = await companionMeeting();
    const entry = nextId('e');
    expect(await applyEvent(state, { type: 'private_ask', at: 11, actorId: BRAM, entryId: entry, text: 'too early' }, cog)).toEqual({ ok: false, refusal: 'meeting_not_ended' });
    await run(state, [{ type: 'end', at: 12, actorId: ADA }, { type: 'private_ask', at: 13, actorId: BRAM, entryId: entry, text: 'BRAM-PRIVATE help me develop the narrative' }], cog);

    expect(privateThread(state, CLEO, BRAM)).toEqual({ ok: false, refusal: 'not_owner' });
    const own = privateThread(state, BRAM, BRAM);
    if (!own.ok) throw new Error(own.refusal);
    expect(own.entries.map((e: { author: string }) => e.author)).toEqual([BRAM, 'maia']);
    expect(JSON.stringify(sharedView(state, ADA))).not.toContain('BRAM-PRIVATE');

    expect(await applyEvent(state, { type: 'share', at: 14, actorId: CLEO, entryId: entry, artifactId: nextId('hr') }, cog)).toEqual({ ok: false, refusal: 'not_owner' });
    expect(await applyEvent(state, { type: 'share', at: 14, actorId: BRAM, entryId: entry, artifactId: nextId('hr') }, cog)).toEqual({ ok: true });
    expect(JSON.stringify(sharedView(state, ADA))).toContain('BRAM-PRIVATE');
  });

  it('refuses sharing without share_artifact consent', async () => {
    const cog = new StubCognition();
    const state = createMeeting(loadSetup('meeting-a'));
    await run(state, [...fullConsent(A).filter((e) => !(e.type === 'consent' && e.participantId === BRAM && e.purpose === 'share_artifact')), { type: 'end', at: 5, actorId: ADA }], cog);
    const entry = nextId('e');
    await run(state, [{ type: 'private_ask', at: 6, actorId: BRAM, entryId: entry, text: 'note' }], cog);
    expect(await applyEvent(state, { type: 'share', at: 7, actorId: BRAM, entryId: entry, artifactId: nextId('hr') }, cog)).toEqual({ ok: false, refusal: 'consent_required' });
  });
});

describe('M-R12 · meetings are isolated', () => {
  it("never shows one team's content to the other", async () => {
    const cogA = new StubCognition();
    const cogB = new StubCognition();
    const a = createMeeting(loadSetup('meeting-a'));
    const B = loadSetup('meeting-b');
    const b = createMeeting(B);
    await run(a, [...fullConsent(A), { type: 'set_mode', at: 2, actorId: ADA, mode: 'companion' }, turn(BRAM, 'TEAM-A-ONLY idea', { addressed: true })], cogA);
    await run(b, [...fullConsent(B), { type: 'set_mode', at: 2, actorId: 'b-esme', mode: 'companion' }, turn('b-finn', 'TEAM-B-ONLY idea', { addressed: true })], cogB);
    expect(cogA.seenText()).not.toContain('TEAM-B-ONLY');
    expect(cogB.seenText()).not.toContain('TEAM-A-ONLY');
    expect(sharedView(a, 'b-esme')).toEqual({ ok: false, refusal: 'unknown_participant' });
    expect(handoffProposals(b, ADA)).toEqual({ ok: false, refusal: 'unknown_participant' });
    expect(await applyEvent(a, turn('b-finn', 'intruder'), cogA)).toEqual({ ok: false, refusal: 'unknown_participant' });
  });
});

describe('M-R13 · no developmental synthesis', () => {
  it('refuses it for anyone', async () => {
    const { state, cog } = await companionMeeting();
    expect(await applyEvent(state, { type: 'synthesize', at: 11, actorId: ADA }, cog)).toEqual({ ok: false, refusal: 'developmental_synthesis_not_permitted' });
    expect(await applyEvent(state, { type: 'synthesize', at: 11, actorId: 'maia' }, cog)).toEqual({ ok: false, refusal: 'developmental_synthesis_not_permitted' });
  });
});

describe('M-R14 · a handoff is only a proposal', () => {
  it('turns an accepted commitment into a proposal awaiting human approval, with no target', async () => {
    const { state, cog } = await companionMeeting();
    const hr = nextId('hr');
    await run(state, [{ type: 'reflect', at: 11, actorId: CLEO, artifactId: hr, text: 'I will draft the production schedule by Friday' }, { type: 'accept', at: 12, actorId: ADA, artifactId: hr, kind: 'commitment', resultId: nextId('ar') }], cog);
    const proposals = handoffProposals(state, DOV);
    if (!proposals.ok) throw new Error(proposals.refusal);
    expect(proposals.proposals).toHaveLength(1);
    expect(proposals.proposals[0]).toMatchObject({ status: 'awaiting_human_approval', target: null });
  });
});

describe('No field describes a person (ruling 2)', () => {
  const PERSON_FIELD = /trait|score|phase|element|style|personality|archetype|temperament|diagnos|profile|rating/;

  it('keeps the whole state, every view, thread, handoff and request free of person-describing fields', async () => {
    const { state, cog } = await companionMeeting();
    const hr = nextId('hr');
    await run(state, [
      turn(BRAM, 'MAIA?', { addressed: true }), { type: 'deliver', at: 11 },
      { type: 'reflect', at: 12, actorId: BRAM, artifactId: hr, text: 'r' },
      { type: 'accept', at: 13, actorId: ADA, artifactId: hr, kind: 'commitment', resultId: nextId('ar') },
      { type: 'end', at: 14, actorId: ADA },
      { type: 'private_ask', at: 15, actorId: BRAM, entryId: nextId('e'), text: 'q' },
    ], cog);
    const keys = new Set<string>();
    const walk = (v: unknown) => { if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { keys.add(k.toLowerCase()); walk(x); } };
    walk(state);
    walk(sharedView(state, ADA));
    walk(privateThread(state, BRAM, BRAM));
    walk(handoffProposals(state, ADA));
    walk(cog.requests);
    expect(keys.size).toBeGreaterThan(20);
    for (const k of keys) expect(k).not.toMatch(PERSON_FIELD);
  });

  it('declares no such field in any type', () => {
    const src = readFileSync(path.join(__dirname, '../types.ts'), 'utf8');
    const fields = [...src.matchAll(/^\s+(?:readonly\s+)?([A-Za-z_]\w*)\??\s*:/gm)].map((m) => m[1].toLowerCase());
    expect(fields.length).toBeGreaterThan(30);
    expect(fields.filter((f) => PERSON_FIELD.test(f))).toEqual([]);
  });
});
