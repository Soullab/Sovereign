/**
 * Which conversation's Undo is kept reachable beside the one on the stage.
 *
 * When the writer moves from one conversation to another in the same section, the one they leave may still hold an
 * edit that can be undone. It is "held aside" so its Undo stays on screen.
 *
 * Founder 2026-12-03: binding a conversation must not silently drop another conversation's working Undo. Before, any
 * incoming conversation with a live accepted edit cleared the held one, even when the incoming edit could itself no
 * longer be undone, leaving the writer with no Undo at all.
 *
 * The rule:
 *  1. Leaving a conversation (same section) whose edit can be undone: THAT one is held.
 *  2. Otherwise, when the incoming conversation has a live accepted edit, the held one is let go only if the incoming
 *     one brings its own working Undo, IS the held one, or is in another section.
 *  3. Otherwise it stays as it was.
 *
 * Pure. The server remains the judge of whether an Undo is admitted; this decides only what stays reachable.
 */
export interface HeldCandidate {
  readonly threadId: string;
  readonly targetSectionId?: string | null;
  readonly application?: { readonly undone: boolean; readonly canUndo: boolean } | null;
}

const undoable = (thread: HeldCandidate | null | undefined): boolean =>
  Boolean(thread?.application && !thread.application.undone && thread.application.canUndo === true);

export function nextHeldApplication<T extends HeldCandidate>(input: {
  readonly previous: T | null; readonly incoming: HeldCandidate; readonly held: T | null;
}): T | null {
  const { previous, incoming, held } = input;
  if (previous && previous.threadId !== incoming.threadId
    && previous.targetSectionId === incoming.targetSectionId && undoable(previous)) return previous;
  if (incoming.application && !incoming.application.undone
    && (undoable(incoming) || held?.threadId === incoming.threadId
      /* A held conversation is shown as "earlier, about the previous wording" of THIS passage's section. Beside a
         conversation in another section that is untrue, so it is let go there, as it always was. */
      || (held !== null && held.targetSectionId !== incoming.targetSectionId))) return null;
  return held;
}
