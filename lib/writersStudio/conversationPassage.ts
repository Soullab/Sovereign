/**
 * What a passage conversation is about, NOW.
 *
 * Founder direction 2026-12-02: a conversation continues across an accepted edit. "Accepting an edit is an event within a
 * creative relationship, not the conclusion of that relationship." Until now the client asked one question of a
 * conversation, "is the held text exactly your original passage?", so the moment the writer pressed "Use it" the
 * conversation no longer matched its own passage, and the next message was sent somewhere else (production walk
 * 2026-12-02, #1800 comments 7349102053 and 7349141057).
 *
 * A conversation is about its original passage, and, while an edit the writer applied in THAT conversation stands, about
 * the wording that edit put on the page. Nothing else. The application must be live (applied, not undone) and must name
 * an exact saved version of this conversation. ⭐ It need NOT still be undoable (review 2026-12-02): the server decides
 * what "Use it" replaces and what MAIA is told from the same record without that condition, and a client that disagreed
 * showed a card striking through words the server would not remove.
 *
 * ⛔ NOT: the head or latest proposal, a proposal the writer never applied, an application that was undone, prose that is merely similar, or anything remembered by the client. A conversation is never rebound
 * to unrelated text.
 *
 * Pure: no state, no reads. The thread is the server's own reading of the conversation.
 */
export interface ConversationForPassage {
  readonly locusText: string;
  readonly versions: readonly { readonly id: string; readonly wording: string }[];
  readonly application?: {
    readonly versionId: string; readonly undone: boolean; readonly canUndo: boolean;
  } | null;
}

/** The wording the conversation's own standing edit put on the page, or null when no such edit stands. */
export function standingAppliedWording(thread: ConversationForPassage | null | undefined): string | null {
  const application = thread?.application;
  if (!thread || !application || application.undone) return null;
  const version = thread.versions.find((candidate) => candidate.id === application.versionId);
  return version && version.wording.length > 0 ? version.wording : null;
}

/** Is this exact text what the conversation is about now: its original passage, or its own standing applied wording? */
export function conversationIsAbout(thread: ConversationForPassage | null | undefined, text: string): boolean {
  if (!thread || !text) return false;
  if (thread.locusText === text) return true;
  return standingAppliedWording(thread) === text;
}

/**
 * The wording an edit card compares a version against: what pressing "Use it" on that version would replace.
 *
 * While an accepted edit of this conversation stands, every OTHER version would replace that standing wording (founder
 * ruling 2026-12-02), so that is what its card shows as changing. The standing version's own card, and every card when
 * nothing stands, compares against the conversation's original passage.
 */
export function cardBaseFor(thread: ConversationForPassage | null | undefined, versionId: string): string | null {
  if (!thread) return null;
  const standing = standingAppliedWording(thread);
  if (standing !== null && thread.application?.versionId !== versionId) return standing;
  return thread.locusText;
}
