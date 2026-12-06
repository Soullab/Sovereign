/**
 * A chapter's earlier passage conversations whose words are no longer on the page.
 *
 * Founder decision 2026-12-05 ("Yes, build it"), after the creative-cycle walk (#1800 comments 7440694140 and
 * 7440748443): a writer undid MAIA's edits, corrected a word in the passage by hand, selected the corrected sentence,
 * and was given a new empty conversation with no way back to the earlier one. The Studio offers a conversation back
 * only for text that exactly equals its original passage or its own standing wording; once the page reads neither,
 * the conversation was still saved and was offered nowhere.
 *
 * ⭐ What this adds: those conversations are LISTED for the writer, who may open one to read it and go on talking.
 * ⛔ The Studio chooses nothing. It does not attach an earlier conversation to the text the writer now holds, does
 *    not guess which changed words "are" the old passage, and never opens one by itself.
 * ⛔ Nothing can be applied from a conversation opened this way: its words are not on the page, so there is no place
 *    for an edit to go. Its cards stay readable; "Use it" and "Change it" are off, and MAIA is asked to reply only.
 *
 * Pure: no state, no reads. The listing is the server's own (`/api/writers-studio/editorial/relationships`).
 */
export interface ListedConversation {
  readonly threadId: string;
  readonly locusText: string;
  readonly standingWording?: string | null;
  readonly openedAt: string;
  readonly lastSpokeAt: string | null;
  readonly turnCount: number;
}

export interface EarlierConversation {
  readonly threadId: string;
  /** The opening words of the passage the conversation was about, for the writer to recognise it by. */
  readonly excerpt: string;
  /** When something was last said in it. */
  readonly lastSpokeAt: string;
  readonly turnCount: number;
}

const EXCERPT_POINTS = 80;

export function passageExcerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const points = Array.from(flat);
  return points.length <= EXCERPT_POINTS ? flat : `${points.slice(0, EXCERPT_POINTS).join('').trimEnd()}…`;
}

/**
 * The conversations of this chapter that the ordinary rule can no longer offer: something was said in them, the page
 * does not read their original passage anywhere, and no edit of theirs stands on the page.
 *
 * ⛔ A conversation whose passage IS on the page is not listed: selecting that passage offers it back, as before.
 * ⛔ An empty conversation (nothing said) is not listed: there is nothing to go back to.
 * Latest first. `sectionBody` is the chapter as it reads now.
 */
export function earlierConversationsOffPage(
  listed: readonly ListedConversation[], sectionBody: string,
): EarlierConversation[] {
  return listed
    .filter((c) => c.turnCount > 0 && c.lastSpokeAt !== null && c.locusText.length > 0
      && !sectionBody.includes(c.locusText)
      && !(typeof c.standingWording === 'string' && c.standingWording.length > 0))
    .map((c) => ({
      threadId: c.threadId, excerpt: passageExcerpt(c.locusText), lastSpokeAt: c.lastSpokeAt as string,
      turnCount: c.turnCount,
    }))
    .sort((a, b) => b.lastSpokeAt.localeCompare(a.lastSpokeAt));
}

/**
 * May a message go to this conversation although the writer is not holding its passage?
 * Only the one conversation the writer reopened from the list, and only while they hold nothing in this chapter: a
 * new selection is a new passage, and its words are never sent into the earlier conversation.
 */
export function reopenedEarlierAllows(
  reopenedThreadId: string | null, threadId: string | null | undefined, holdingInSection: boolean,
): boolean {
  return reopenedThreadId !== null && threadId === reopenedThreadId && !holdingInSection;
}

/** The Studio's own words on a conversation opened this way. The Studio says it, not MAIA. */
export const EARLIER_CONVERSATION_NOTE =
  'The words this conversation was about are no longer on your page, so nothing here can be applied. '
  + 'It is yours to read and continue. For a new edit, select the passage as it reads now.';

export const EARLIER_CONVERSATION_PASSAGE_LABEL = 'The passage this conversation was about';
