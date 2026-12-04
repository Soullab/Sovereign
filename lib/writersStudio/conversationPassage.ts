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
 * what "Use it" replaces and what MAIA is told from the same record without that condition. The server ALSO requires
 * the page to read that wording; this function does not see the page, so callers that show or act on it check the page
 * themselves (`cardBaseFor` with the section body; the controller's place check).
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
    /** Server-read: the standing wording is on the page once, where the edit put it. Absent = not known. */
    readonly atItsPlace?: boolean;
    /** Server-read: the exact words the standing edit replaced, from its own permission record. */
    readonly replacedText?: string;
  } | null;
}

/** The wording the conversation's own standing edit put on the page, or null when no such edit stands. */
export function standingAppliedWording(thread: ConversationForPassage | null | undefined): string | null {
  const application = thread?.application;
  /* ⛔ The server read the page and the wording is NOT where the edit put it (changed by hand, or identical words
     elsewhere): it is not treated as the passage here. The server refuses "Use it" in that state; it does not fall
     back to the original, so a card shown then describes a change that will be refused, with the reason given. */
  if (!thread || !application || application.undone || application.atItsPlace === false) return null;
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
 *
 * ⛔ Only while the section READS the standing wording. If the writer changed it by hand, the card must not strike
 * through that wording: it falls back to the original passage. The server refuses "Use it" in that state, and MAIA
 * offers no new card there (review 2026-12-03); a card already on screen then describes a change that is refused. `sectionBody` absent means the page is not known here, and the record alone decides.
 */
export function cardBaseFor(
  thread: ConversationForPassage | null | undefined, versionId: string, sectionBody?: string | null,
): string | null {
  if (!thread) return null;
  const standing = standingAppliedWording(thread);
  const onPage = typeof sectionBody !== 'string' || (standing !== null && sectionBody.includes(standing));
  /* ⭐ The card of the wording that stands is identified by its WORDING, not its id (walk 2026-12-03): "Use it" saves
     the writer's own copy of MAIA's version and applies the copy, so the card on screen (MAIA's version) never has the
     applied id. Compared by id it was "another version", measured against the page it had itself produced, and read
     "No change to your words". What it changed is the text its application replaced: the server's own record when it
     sent one (a second accepted edit replaces the first, not the original), otherwise the original passage. */
  /* ⭐ By the RECORD, whether or not the page still reads it (review 2026-12-03): the panel shows "You used this" from
     the same record, so the card must show what that use changed even after a hand change or for a deletion. */
  const application = thread.application && !thread.application.undone ? thread.application : null;
  const usedWording = application
    ? thread.versions.find((candidate) => candidate.id === application.versionId)?.wording ?? null : null;
  const wording = thread.versions.find((candidate) => candidate.id === versionId)?.wording ?? null;
  const isUsed = application !== null
    && (application.versionId === versionId || (usedWording !== null && wording === usedWording));
  if (isUsed) return application.replacedText ?? thread.locusText;
  if (standing !== null && onPage) return standing;
  return thread.locusText;
}
