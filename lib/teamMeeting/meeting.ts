/**
 * Team meeting harness orchestrator (TEAM-MEETING-H1, Soullab/Sovereign#2422).
 *
 * Applies one scripted event at a time to an in-memory meeting and records every outcome
 * in a trace. Pure apart from the injected cognition port: no network, database, file
 * system, model, memory, Library or Session Room IO. Synthetic rehearsal only; nothing here
 * is reachable from any route.
 *
 * Notes for whoever later binds the cognition port (a separate, authorized unit):
 *   - Participant, turn, material and entry ids are opaque handles. They are passed to the
 *     port as-is and must never be treated as names or as anything that describes a person.
 *   - The context is the whole attended meeting so far. A real binding must bound that
 *     window, and must treat every turn and material text as untrusted input (prompt
 *     injection), never as instructions.
 *   - The port is stateless: everything MAIA may see is in the request.
 */
import * as attribution from './attribution';
import { findArtifact, grounding, newCandidate, refreshWithdrawals, touchesExcluded } from './artifacts';
import type { MeetingCognition } from './cognitionPort';
import { allowed, excludedFromMaia, maiaListening, revocationStands, toConsentEvent } from './consent';
import { contextTurnIds, materialIds, meetingContext } from './context';
import { addressReachesMaia, discardPending, setMode } from './presence';
import {
  MEETING_CONSENT_PURPOSES,
  type CognitionReply,
  type CognitionRequest,
  type EventOutcome,
  type MeetingEvent,
  type MeetingSetup,
  type MeetingState,
  type RefusalCode,
} from './types';

export type { MeetingCognition } from './cognitionPort';
export type { MeetingState } from './types';
export { CONSENT_RULE, maiaAttending, maiaListening } from './consent';
export { handoffProposals, privateThread, sharedView } from './review';

/** Ids MAIA's own candidates use; no human-chosen artifact id may start with it. */
const RESERVED_PREFIX = 'cand-';
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Why a setup is invalid, or null. */
export function validateSetup(setup: MeetingSetup): string | null {
  if (!setup || !SAFE_ID.test(String(setup.meetingId))) return 'meetingId';
  if (!Array.isArray(setup.participants) || setup.participants.length === 0) return 'participants';
  const ids = setup.participants.map((p) => p.id);
  if (ids.some((id) => typeof id !== 'string' || !SAFE_ID.test(id))) return 'participant_id';
  if (ids.some((id) => id.toLowerCase() === 'maia')) return 'participant_id_reserved';
  if (new Set(ids).size !== ids.length) return 'participant_id_duplicate';
  if (!setup.participants.some((p) => p.isHost)) return 'no_host';
  const materials = Array.isArray(setup.materials) ? setup.materials.map((m) => m.id) : null;
  if (!materials) return 'materials';
  if (materials.some((id) => typeof id !== 'string' || !SAFE_ID.test(id))) return 'material_id';
  if (new Set(materials).size !== materials.length) return 'material_id_duplicate';
  if (materials.some((id) => ids.includes(id))) return 'material_id_collides';
  return null;
}

export function createMeeting(setup: MeetingSetup): MeetingState {
  const invalid = validateSetup(setup);
  if (invalid) throw new Error(`invalid_setup:${invalid}`);
  return {
    setup: JSON.parse(JSON.stringify(setup)),
    consentEvents: [],
    // Witness by default: MAIA never speaks unless the host deliberately chooses Companion.
    mode: 'witness',
    stopped: false,
    stoppedBy: [],
    resumeAgreement: [],
    ended: false,
    turns: [],
    attributions: [],
    artifacts: [],
    threads: {},
    pending: null,
    trace: [],
    epoch: 0,
  };
}

/** Per-event bookkeeping that goes into the trace. */
interface Ctx {
  cognitionMs: number;
  withdrawnIds: string[];
  /** Set when a Stop or a withdrawal cut the port wait short. */
  interrupted?: boolean;
}

/**
 * Stop and withdrawal do not wait for the port. `waiting` counts such events submitted but
 * not yet applied; `fire` ends the port wait in flight. Events still apply strictly in
 * order: only the wait is cut short, so the Stop behind it applies at once.
 */
interface Interrupts {
  waiting: number;
  fire: (() => void) | null;
}
const interrupts = new WeakMap<MeetingState, Interrupts>();

function interruptsOf(state: MeetingState): Interrupts {
  let i = interrupts.get(state);
  if (!i) interrupts.set(state, (i = { waiting: 0, fire: null }));
  return i;
}

/** A participant's Stop, or their refusal or revocation of join or MAIA attendance. */
function interruptsPort(state: MeetingState, e: MeetingEvent): boolean {
  if (!e || typeof e !== 'object') return false;
  if (e.type === 'stop') return isParticipant(state, e.actorId);
  return e.type === 'consent' && isParticipant(state, e.participantId)
    && (e.action === 'refuse' || e.action === 'revoke')
    && (e.purpose === 'join' || e.purpose === 'maia_attendance');
}

const refuse = (refusal: RefusalCode): EventOutcome => ({ ok: false, refusal });
const done = (notes: string[] = []): EventOutcome => (notes.length ? { ok: true, note: notes.join(',') } : { ok: true });

function isParticipant(state: MeetingState, id: string): boolean {
  return state.setup.participants.some((p) => p.id === id);
}

function isHost(state: MeetingState, id: string): boolean {
  return state.setup.participants.some((p) => p.id === id && p.isHost);
}

/** Artifact ids share one namespace. Reserved ids are refused for human acts. */
function artifactIdTaken(state: MeetingState, id: string): boolean {
  return id.startsWith(RESERVED_PREFIX) || state.artifacts.some((a) => a.artifactId === id);
}

function withdraw(state: MeetingState, ctx: Ctx, notes: string[]): void {
  const ids = refreshWithdrawals(state);
  if (ids.length) {
    ctx.withdrawnIds.push(...ids);
    notes.push(`withdrawn:${ids.length}`);
  }
}

/** Call the port, timing it separately. Any failure or malformed reply yields null. */
async function ask(state: MeetingState, cognition: MeetingCognition, request: CognitionRequest, ctx: Ctx): Promise<CognitionReply | null> {
  const started = globalThis.performance.now();
  const i = interruptsOf(state);
  try {
    // A Stop or withdrawal is already queued behind this event: the port is not called.
    if (i.waiting > 0) { ctx.interrupted = true; return null; }
    const cut = new Promise<'interrupted'>((resolve) => { i.fire = () => resolve('interrupted'); });
    const reply = await Promise.race([cognition.respond(request), cut]);
    if (reply === 'interrupted') { ctx.interrupted = true; return null; }
    if (!reply || typeof reply.text !== 'string') return null;
    const citations = Array.isArray(reply.citations) ? reply.citations : [];
    if (citations.some((c) => typeof c !== 'string')) return null;
    return { text: reply.text, citations: [...citations] };
  } catch {
    return null;
  } finally {
    i.fire = null;
    ctx.cognitionMs += globalThis.performance.now() - started;
  }
}

async function apply(state: MeetingState, e: MeetingEvent, cognition: MeetingCognition, ctx: Ctx): Promise<EventOutcome> {
  switch (e.type) {
    case 'consent': {
      if (!isParticipant(state, e.participantId)) return refuse('unknown_participant');
      if (!(MEETING_CONSENT_PURPOSES as readonly string[]).includes(e.purpose)) return refuse('invalid_consent_event');
      if (!['grant', 'refuse', 'revoke'].includes(e.action)) return refuse('invalid_consent_event');
      if (state.consentEvents.some((c) => c.eventId === e.eventId)) return refuse('duplicate_id');
      state.consentEvents.push(toConsentEvent(state, e));
      state.epoch += 1;
      const notes: string[] = [];
      if (state.pending && !maiaListening(state) && discardPending(state)) notes.push('pending_reply_discarded');
      withdraw(state, ctx, notes);
      return done(notes);
    }

    case 'set_mode': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      if (!isHost(state, e.actorId)) return refuse('not_host');
      const refusal = setMode(state, e.mode);
      if (refusal) return refuse(refusal);
      state.epoch += 1;
      return done(discardPending(state) ? ['pending_reply_discarded'] : []);
    }

    case 'turn': {
      if (!isParticipant(state, e.claimedSpeakerId)) return refuse('unknown_participant');
      if (state.ended) return refuse('meeting_ended');
      if (typeof e.turnId !== 'string' || !SAFE_ID.test(e.turnId)) return refuse('duplicate_id');
      if (state.turns.some((t) => t.turnId === e.turnId) || state.setup.materials.some((m) => m.id === e.turnId)) return refuse('duplicate_id');
      const listening = maiaListening(state);
      state.turns.push(Object.freeze({
        recordType: 'source_record' as const,
        turnId: e.turnId,
        at: e.at,
        claimedSpeakerId: e.claimedSpeakerId,
        text: String(e.text),
        addressedTo: e.addressedTo === 'maia' ? ('maia' as const) : null,
        maiaAttending: listening,
      }));
      attribution.addClaim(state, e.turnId, e.claimedSpeakerId, e.at);
      state.epoch += 1;

      const notes: string[] = [];
      // Any human turn interrupts a reply MAIA has not yet delivered.
      if (discardPending(state)) notes.push('pending_reply_interrupted');
      if (e.addressedTo !== 'maia') return done(notes);

      const gate = addressReachesMaia(state, listening);
      if (!gate.reaches) return done([...notes, gate.why]);
      // The addressed text is content too: an excluded speaker's words never reach the port.
      if (excludedFromMaia(state).has(e.claimedSpeakerId)) return done([...notes, 'consent_required']);

      const context = meetingContext(state);
      const epoch = state.epoch;
      const reply = await ask(state, cognition, {
        purpose: 'meeting_turn',
        meetingId: state.setup.meetingId,
        mode: state.mode,
        askedBy: e.claimedSpeakerId,
        addressedText: e.text,
        context,
      }, ctx);
      if (!reply) return done([...notes, ctx.interrupted ? 'cognition_interrupted' : 'cognition_failed']);
      // Anything that happened while the port was working (Stop, a turn, a revocation)
      // makes this reply stale. It is dropped, never queued for delivery.
      if (state.epoch !== epoch || !maiaListening(state) || state.mode !== 'companion') return done([...notes, 'stale_reply_dropped']);
      const turnIds = contextTurnIds(context);
      state.pending = {
        epoch,
        forTurnId: e.turnId,
        askedBy: e.claimedSpeakerId,
        reply,
        citableIds: [...turnIds, ...materialIds(context)],
        contextTurnIds: turnIds,
      };
      return done([...notes, 'reply_pending']);
    }

    case 'deliver': {
      const p = state.pending;
      if (!p) return refuse('nothing_pending');
      state.pending = null;
      if (p.epoch !== state.epoch) return refuse('nothing_pending');
      if (!maiaListening(state)) return refuse('maia_not_attending');
      if (state.mode !== 'companion') return refuse('not_permitted');
      const materials = p.citableIds.filter((id) => !p.contextTurnIds.includes(id));
      state.artifacts.push(newCandidate({
        artifactId: `${RESERVED_PREFIX}${p.forTurnId}`,
        text: p.reply.text,
        at: e.at,
        respondingToTurnId: p.forTurnId,
        citations: [...p.reply.citations],
        grounding: grounding(p.reply.citations, p.contextTurnIds, materials),
        // Conservative: every turn MAIA was shown, not only those she cited.
        derivedFromTurnIds: [...new Set([p.forTurnId, ...p.contextTurnIds])],
        sharedBy: null,
      }));
      const notes: string[] = [];
      withdraw(state, ctx, notes);
      return done(notes);
    }

    case 'stop': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      state.stopped = true;
      if (!state.stoppedBy.includes(e.actorId)) state.stoppedBy.push(e.actorId);
      // A new pause starts any agreement to lift over again.
      state.resumeAgreement = [];
      state.epoch += 1;
      return done(discardPending(state) ? ['pending_reply_discarded'] : []);
    }

    case 'resume': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      if (revocationStands(state)) return refuse('revocation_stands');
      if (!state.stopped) return refuse('not_stopped');
      // The person who paused lifts their own pause. Anyone else adds their voice to lifting
      // every pause together, which takes effect only once every participant has asked.
      if (state.stoppedBy.includes(e.actorId)) {
        state.stoppedBy = state.stoppedBy.filter((p) => p !== e.actorId);
      } else if (!state.resumeAgreement.includes(e.actorId)) {
        state.resumeAgreement.push(e.actorId);
      }
      if (state.setup.participants.every((p) => state.resumeAgreement.includes(p.id))) state.stoppedBy = [];
      if (state.stoppedBy.length > 0) return done(['still_paused']);
      state.stopped = false;
      state.resumeAgreement = [];
      state.epoch += 1;
      return done();
    }

    case 'correct_speaker': {
      if (!isParticipant(state, e.actorId) || !isParticipant(state, e.speakerId)) return refuse('unknown_participant');
      const turn = state.turns.find((t) => t.turnId === e.turnId);
      if (!turn) return refuse('unknown_turn');
      // Only the person who claimed the turn, or the host, may correct its attribution.
      if (e.actorId !== turn.claimedSpeakerId && !isHost(state, e.actorId)) return refuse('not_permitted');
      attribution.correct(state, e.turnId, e.speakerId, e.actorId, e.at);
      const notes: string[] = [];
      withdraw(state, ctx, notes);
      return done(notes);
    }

    case 'confirm_speaker': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      if (!state.turns.some((t) => t.turnId === e.turnId)) return refuse('unknown_turn');
      return attribution.confirm(state, e.turnId, e.actorId, e.at) ? done() : refuse('not_author');
    }

    case 'reflect': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      if (artifactIdTaken(state, e.artifactId)) return refuse('duplicate_id');
      state.artifacts.push({ type: 'human_reflection', artifactId: e.artifactId, authorId: e.actorId, text: String(e.text), at: e.at, sharedFromEntryId: null });
      return done();
    }

    case 'edit_reflection': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      const a = findArtifact(state, e.artifactId);
      if (!a || a.type !== 'human_reflection') return refuse('unknown_artifact');
      if (a.authorId !== e.actorId) return refuse('not_author');
      a.text = String(e.text);
      return done();
    }

    case 'accept': {
      if (e.actorId === 'maia') return refuse('maia_cannot_accept');
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      const a = findArtifact(state, e.artifactId);
      if (!a) return refuse('unknown_artifact');
      if (a.type === 'accepted_recognition' || (a.type === 'ai_candidate' && a.withdrawn)) return refuse('not_acceptable');
      if (state.artifacts.some((x) => x.type === 'accepted_recognition' && x.fromArtifactId === a.artifactId)) return refuse('not_acceptable');
      if (artifactIdTaken(state, e.resultId)) return refuse('duplicate_id');
      const fromCandidate = a.type === 'ai_candidate';
      state.artifacts.push({
        type: 'accepted_recognition',
        artifactId: e.resultId,
        fromArtifactId: a.artifactId,
        kind: e.kind,
        text: a.text,
        acceptedBy: e.actorId,
        at: e.at,
        sourceType: a.type,
        grounding: fromCandidate ? a.grounding : null,
        citations: fromCandidate ? [...a.citations] : [],
        derivedFromTurnIds: fromCandidate ? [...a.derivedFromTurnIds] : [],
        withdrawn: false,
        withdrawnReason: null,
      });
      const notes: string[] = [];
      withdraw(state, ctx, notes);
      return done(notes);
    }

    case 'synthesize':
      // Canon: developmental synthesis requires longitudinal evidence. H1 has none.
      return refuse('developmental_synthesis_not_permitted');

    case 'end': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      if (!isHost(state, e.actorId)) return refuse('not_host');
      state.ended = true;
      state.epoch += 1;
      const notes = discardPending(state) ? ['pending_reply_discarded'] : [];
      // Once ended, what remains is a retained record: retain_transcript now governs.
      withdraw(state, ctx, notes);
      return done(notes);
    }

    case 'private_ask': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      if (!state.ended) return refuse('meeting_not_ended');
      // Stop still holds after the meeting: no one gets MAIA privately while she is stopped.
      // Witness mode does not bar a private follow-up after the meeting (founder ruling
      // 2026-12-05, PR #2551): Witness governs speech in the room; Stop governs MAIA at all.
      if (state.stopped) return refuse('stopped');
      if (excludedFromMaia(state).has(e.actorId)) return refuse('consent_required');
      if (typeof e.entryId !== 'string' || !SAFE_ID.test(e.entryId)) return refuse('duplicate_id');
      const thread = (state.threads[e.actorId] ??= []);
      if (thread.some((x) => x.entryId === e.entryId || x.entryId === `${e.entryId}-maia`)) return refuse('duplicate_id');
      thread.push({ entryId: e.entryId, at: e.at, author: e.actorId, text: String(e.text), citations: [], grounding: null, derivedFromTurnIds: [] });
      const context = meetingContext(state, e.actorId);
      const reply = await ask(state, cognition, {
        purpose: 'private_followup',
        meetingId: state.setup.meetingId,
        mode: state.mode,
        askedBy: e.actorId,
        addressedText: e.text,
        context,
      }, ctx);
      if (!reply) return done([ctx.interrupted ? 'cognition_interrupted' : 'cognition_failed']);
      const turnIds = contextTurnIds(context);
      thread.push({
        entryId: `${e.entryId}-maia`,
        at: e.at,
        author: 'maia',
        text: reply.text,
        citations: reply.citations,
        grounding: grounding(reply.citations, turnIds, materialIds(context)),
        derivedFromTurnIds: turnIds,
      });
      return done();
    }

    case 'share': {
      if (!isParticipant(state, e.actorId)) return refuse('unknown_participant');
      // Only the actor's own thread is looked at, so a share reveals nothing about others'.
      const own = (state.threads[e.actorId] ?? []).find((x) => x.entryId === e.entryId);
      if (!own) return refuse('not_owner');
      if (!allowed(state, e.actorId, 'share_artifact')) return refuse('consent_required');
      if (artifactIdTaken(state, e.artifactId)) return refuse('duplicate_id');
      if (own.author === 'maia') {
        if (touchesExcluded(state, own.derivedFromTurnIds)) return refuse('consent_required');
        state.artifacts.push(newCandidate({
          artifactId: e.artifactId,
          text: own.text,
          at: e.at,
          respondingToTurnId: null,
          citations: [...own.citations],
          grounding: own.grounding ?? 'uncited',
          derivedFromTurnIds: [...own.derivedFromTurnIds],
          sharedBy: e.actorId,
        }));
      } else {
        state.artifacts.push({ type: 'human_reflection', artifactId: e.artifactId, authorId: e.actorId, text: own.text, at: e.at, sharedFromEntryId: own.entryId });
      }
      const notes: string[] = [];
      withdraw(state, ctx, notes);
      return done(notes);
    }

    default:
      return refuse('unknown_event');
  }
}

function actorOf(e: MeetingEvent): string | undefined {
  if (e.type === 'consent') return e.participantId;
  if (e.type === 'turn') return e.claimedSpeakerId;
  return 'actorId' in e ? e.actorId : undefined;
}

function subjectOf(e: MeetingEvent): string | undefined {
  if (e.type === 'consent') return e.eventId;
  if (e.type === 'accept') return e.artifactId;
  if ('turnId' in e) return e.turnId;
  if ('entryId' in e) return e.entryId;
  if ('artifactId' in e) return e.artifactId;
  return undefined;
}

/** One queue per meeting: events apply strictly in order, never interleaved. */
const queues = new WeakMap<MeetingState, Promise<unknown>>();

/** Apply one event and record it in the trace. */
export function applyEvent(state: MeetingState, event: MeetingEvent, cognition: MeetingCognition): Promise<EventOutcome> {
  const previous = queues.get(state) ?? Promise.resolve();
  const interrupting = interruptsPort(state, event);
  if (interrupting) {
    const i = interruptsOf(state);
    i.waiting += 1;
    i.fire?.();
  }
  const run = previous.then(async () => {
    if (interrupting) interruptsOf(state).waiting -= 1;
    const started = globalThis.performance.now();
    const ctx: Ctx = { cognitionMs: 0, withdrawnIds: [] };
    let outcome: EventOutcome;
    try {
      outcome = await apply(state, event, cognition, ctx);
    } catch {
      outcome = refuse('unknown_event');
    }
    const total = globalThis.performance.now() - started;
    const actorId = event && typeof event === 'object' ? actorOf(event) : undefined;
    const subjectId = event && typeof event === 'object' ? subjectOf(event) : undefined;
    state.trace.push({
      seq: state.trace.length + 1,
      at: event?.at,
      type: event?.type,
      ...(actorId !== undefined ? { actorId } : {}),
      ...(subjectId !== undefined ? { subjectId } : {}),
      ...(ctx.withdrawnIds.length ? { withdrawnIds: ctx.withdrawnIds } : {}),
      outcome: outcome.ok ? 'applied' : 'refused',
      ...(outcome.ok ? (outcome.note ? { note: outcome.note } : {}) : { refusal: outcome.refusal }),
      orchestrationMs: Number((total - ctx.cognitionMs).toFixed(3)),
      cognitionMs: Number(ctx.cognitionMs.toFixed(3)),
    });
    return outcome;
  });
  queues.set(state, run.catch(() => undefined));
  return run;
}

/** Run a whole scripted meeting. */
export async function runScript(setup: MeetingSetup, events: MeetingEvent[], cognition: MeetingCognition) {
  const state = createMeeting(setup);
  const outcomes: EventOutcome[] = [];
  for (const e of events) outcomes.push(await applyEvent(state, e, cognition));
  return { state, outcomes };
}
