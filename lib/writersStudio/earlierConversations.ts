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
  /** The passage it was about, as it read then. Checked against the page as it reads NOW before it is shown. */
  readonly locusText: string;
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
      turnCount: c.turnCount, locusText: c.locusText,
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

/**
 * The listed conversations whose words are STILL off the page as it reads now.
 *
 * Walk 2026-12-06 (#2550 at `d7f21d6d0`): the list is made when the Studio reads the chapter's conversations. An edit
 * applied afterwards put one listed conversation's words back on the page, and it was still listed as "no longer on
 * your page". Checked again at every render against the live text, so the list says only what is true now.
 * A conversation whose words came back is not lost: selecting them offers it back by the ordinary rule.
 */
export function stillOffPage(items: readonly EarlierConversation[], sectionBody: string): EarlierConversation[] {
  return items.filter((c) => !sectionBody.includes(c.locusText));
}

/**
 * ⭐ UNIT 2 (founder 2026-12-06, "Yes, build Unit 2"): the conversation is kept apart from Undo.
 *
 * On a return to a chapter, the Studio brought MAIA's last conversation there back ONLY when it still held an edit
 * that could be undone (#2048, `f0b2a6001`); otherwise it was dropped without a word. Founder: "Losing an edit's
 * validity must not by itself lose a conversation."
 *
 * ⭐ What this adds: that conversation is OFFERED, in one quiet line, when nothing of it can be undone.
 * ⛔ It is never opened for the writer. #2048 (Academy walk, 2026-11-01) stands: a place that reopened its old
 *    conversation by itself left the writer unable to begin again. Opening it is the writer's click.
 * ⛔ The offer grants nothing. Opened, the conversation follows the rules that already exist: its words on the page
 *    once, it is the ordinary conversation about them; otherwise it is read and continued with nothing to apply.
 *
 * Pure. `listed` is the server's listing of this chapter's conversations.
 */
export interface ReturnOffer {
  readonly sectionId: string;
  readonly threadId: string;
  readonly excerpt: string;
  readonly lastSpokeAt: string;
}

export function returnOfferFor(
  listed: readonly ListedConversation[], threadId: string, sectionId: string,
): ReturnOffer | null {
  const c = listed.find((x) => x.threadId === threadId);
  if (!c || c.turnCount <= 0 || c.lastSpokeAt === null || c.locusText.length === 0) return null;
  /* Quoted by the words the writer will recognise: the wording its accepted edit put on the page, when the server
     found it there, else the passage as it read when the conversation began (walk 2026-12-06: after an accepted edit
     the offer quoted the wording from before it). */
  const words = typeof c.standingWording === 'string' && c.standingWording.length > 0 ? c.standingWording : c.locusText;
  return { sectionId, threadId, excerpt: passageExcerpt(words), lastSpokeAt: c.lastSpokeAt };
}

/** May this conversation be opened by the writer's click? Only one the Studio itself listed or offered here. */
export function writerMayOpen(
  threadId: string, sectionId: string,
  listed: { sectionId: string; items: readonly EarlierConversation[] } | null,
  offer: ReturnOffer | null,
): boolean {
  return (listed?.sectionId === sectionId && listed.items.some((c) => c.threadId === threadId))
    || (offer?.sectionId === sectionId && offer.threadId === threadId);
}

/** "Last spoke 5 Dec 2026" in the reader's own locale; empty when the date cannot be read. */
export function lastSpokeLabel(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : `Last spoke ${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/** The Studio's words for the offer. Plain, and the writer's to take or leave. */
export const RETURN_OFFER_HEADING = 'Your last conversation with MAIA here';
export const RETURN_OFFER_OPEN = 'Open it';
