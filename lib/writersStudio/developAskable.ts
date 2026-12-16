/**
 * ⭐ STANDING FOUNDER RULE FOR DEVELOP (stated repeatedly; recorded 2026-11-09: "this is not a new design request but one I have to
 * continually ask for"): EVERY capability on the Develop stage must be reachable by asking MAIA, as an offer the writer clicks
 * (a Design 1B studio action), or IS itself a way of talking to her. A capability that is not is a DEFECT against the rule, not
 * optional scope.
 *
 * This registry is the acceptance check. `developAskable.test.ts` fails when a control appears on the stage or in its conversation that
 * is not listed here, or when a listed offer is not a real Work-conversation action. Defects are listed openly, never hidden.
 */
import type { StudioActionId } from './studioActions';

export type Reach =
  | { kind: 'offer'; action: StudioActionId }          // MAIA may offer it; the writer's click performs it
  | { kind: 'conversation' }                           // the control is itself a way of asking her
  | { kind: 'doorway' }                                // a control that only reveals others; lawful only while every capability behind it is reachable
  | { kind: 'authorship'; ruling: string }             // the writer's own act of authorship, exempt from the rule by a recorded founder ruling; MAIA never performs or offers it
  | { kind: 'defect'; note: string };                  // not reachable through her yet: a defect against the rule

export type DevelopCapability = {
  readonly key: string;
  readonly what: string;
  /** the data-attributes of the stage/conversation controls that perform it (the test checks every control is listed somewhere) */
  readonly controls: readonly string[];
  readonly reach: Reach;
};

export const DEVELOP_CAPABILITIES: readonly DevelopCapability[] = [
  { key: 'ask-about-selection', what: 'talk about words selected in the chapter', controls: ['data-develop-ask-about'], reach: { kind: 'conversation' } },
  { key: 'ways-in', what: 'starter questions', controls: ['data-develop-starters'], reach: { kind: 'conversation' } },
  { key: 'reorient', what: 'Where are we?', controls: ['data-reorient-work', 'data-reorientation-confirm'], reach: { kind: 'conversation' } },
  { key: 'presentation', what: 'change how the Studio looks, by asking in words', controls: ['data-maia-presentation-confirm'], reach: { kind: 'conversation' } },
  { key: 'view', what: 'choose the View (Quiet / Balanced / All tools); asking in words ("simplify", "show me all the tools") offers the same change', controls: ['data-develop-view'], reach: { kind: 'conversation' } },
  { key: 'resume-conversation', what: 'continue an earlier conversation', controls: ['data-discovery'], reach: { kind: 'conversation' } },
  { key: 'send', what: 'ask MAIA', controls: ['data-maia-composer', 'data-maia-composer-input'], reach: { kind: 'conversation' } },
  { key: 'correct-maia', what: 'correct MAIA’s understanding (and answer her when she asks whether to keep a correction)', controls: ['data-maia-correction', 'data-correction-offer-accept', 'data-correction-offer-decline'], reach: { kind: 'conversation' } },
  { key: 'read-chapter', what: 'MAIA reads the chapter (and shows what she read: the reading line, her quoted words marked in the text, her reading beside the conversation)',
    controls: ['data-develop-read-chapter', 'data-develop-reading-line', 'data-develop-evidence', 'data-develop-cited-here', 'data-develop-reading-card', 'data-develop-reading-items', 'data-develop-reading-item', 'data-develop-maia-read-chapter'],
    reach: { kind: 'offer', action: 'read-chapter' } },
  { key: 'reading-choices', what: 'after her reading: go through what she noticed, talk about a passage, work toward a revision, leave it', controls: ['data-develop-choice'], reach: { kind: 'conversation' } },
  { key: 'editorial-pass', what: 'the whole-book editorial pass, started and followed from the stage', controls: ['data-develop-pass', 'data-develop-pass-progress', 'data-develop-pass-go', 'data-develop-pass-cancel'], reach: { kind: 'offer', action: 'editorial-pass' } },
  /* Founder "Build it" 2026-12-15 (D3, lenses become ways of asking MAIA): each way of seeing now asks MAIA about the whole book, so the
     ways row IS a way of talking to her. This closes the 2026-11-11 'lenses' defect. A lens page reached by its address keeps Back to the reading. */
  { key: 'ways-of-seeing', what: 'a way of seeing (structure, arc, voice, quotations …) asks MAIA about the whole book; she answers and lights the passage', controls: ['data-develop-ways', 'data-develop-way', 'data-develop-invitations'], reach: { kind: 'conversation' } },
  { key: 'lens-back', what: 'Back to the reading from a lens page opened by its address', controls: ['data-lens-back'], reach: { kind: 'doorway' } },
  { key: 'scale', what: 'The whole / Chapter / Passage: the same book at three scales (MAIA brings a passage into view at chapter scale herself)', controls: ['data-develop-scale'], reach: { kind: 'doorway' } },
  { key: 'whole-book-scope', what: 'ask about where I am, or about the whole book', controls: ['data-carry-scope', 'data-whole-book-offer', 'data-whole-book-on', 'data-whole-book-read', 'data-whole-book-note', 'data-whole-book-ask', 'data-whole-book-ask-yes', 'data-whole-book-ask-here'], reach: { kind: 'conversation' } },
  { key: 'grant-reading', what: 'let MAIA read saved chapter / work', controls: ['data-develop-holdings'], reach: { kind: 'offer', action: 'grant-reading' } },
  { key: 'make-plan', what: 'make a plan', controls: ['data-develop-plan-start'], reach: { kind: 'offer', action: 'make-plan' } },
  { key: 'note-settled', what: 'note a settled decision', controls: ['data-note-settled', 'data-note-settled-confirm'], reach: { kind: 'offer', action: 'note-settled' } },
  { key: 'open-in-write', what: 'work on the passage in Write (Edit in Write, passage desk)', controls: ['data-develop-edit-in-write'], reach: { kind: 'offer', action: 'open-desk' } },
  { key: 'editorial-pass', what: 'more ways to explore / editorial pass', controls: [], reach: { kind: 'offer', action: 'editorial-pass' } },
  { key: 'new-conversation', what: 'start a new conversation', controls: ['data-start-fresh-work-conversation', 'data-start-fresh-quiet'], reach: { kind: 'offer', action: 'new-conversation' } },
  { key: 'revoke-reading', what: 'stop MAIA reading saved work', controls: ['data-develop-holdings'], reach: { kind: 'offer', action: 'show' } },
  { key: 'edit-plan', what: 'change, resolve, set aside or remove a plan step', controls: ['data-develop-plan-step'], reach: { kind: 'offer', action: 'show' } },
  { key: 'work-on-step', what: 'open a plan step at the passage desk', controls: ['data-develop-plan-work'], reach: { kind: 'offer', action: 'show' } },
  { key: 'delete-plan', what: 'delete the plan', controls: ['data-develop-plan-delete'], reach: { kind: 'offer', action: 'show' } },
  { key: 'withdraw-settled', what: 'withdraw a settled decision', controls: ['data-develop-holdings'], reach: { kind: 'offer', action: 'show' } },
  { key: 'book-kind', what: 'say what kind of book this is', controls: ['data-develop-kind'], reach: { kind: 'offer', action: 'show' } },
  { key: 'change-chapter', what: 'move to another chapter (also by choosing it in the whole book)', controls: ['data-develop-chapter-select', 'data-depth', 'data-develop-whole-section'], reach: { kind: 'offer', action: 'go-chapter' } },
  { key: 'what-she-read', what: 'see the chapters she read, in place', controls: ['data-develop-excerpt'], reach: { kind: 'offer', action: 'show' } },
  { key: 'keeps', what: 'offer a kept passage into the conversation', controls: ['data-keeps-toggle', 'data-keeps-chooser'], reach: { kind: 'offer', action: 'show-keeps' } },
  { key: 'open-in-maia', what: 'continue in MAIA', controls: ['data-open-in-maia'], reach: { kind: 'offer', action: 'open-in-maia' } },
  { key: 'focus', what: 'focus the conversation', controls: ['data-maia-focus-toggle'], reach: { kind: 'offer', action: 'focus' } },
  { key: 'close-conversation', what: 'close the conversation', controls: ['data-close-conversation'], reach: { kind: 'offer', action: 'close-conversation' } },
  /* Classified 2026-12-01 (controls added 2026-11-21 … 11-29 that were never listed here). */
  /* Browser walk 2026-12-01 (local harness): find-a-beginning, keep-my-words and "Try this on my page" are rendered by the Work conversation only
     when its host wires them, and today only Write does (P4R1Pc3WriteEditView); they do not appear in Develop. They are listed because the
     acceptance test scans WorkConversation.tsx, the conversation both rooms share. */
  { key: 'find-a-beginning', what: 'Help me find a beginning: one press sends those words only; the shape of her answer is server-owned', controls: ['data-start-intent-send', 'data-start-intent-dismiss'], reach: { kind: 'conversation' } },
  { key: 'suggested-start', what: 'a suggested start beside the message box: Use this puts it in the box, unsent; Not now removes it', controls: ['data-composer-starter-use', 'data-composer-starter-dismiss'], reach: { kind: 'conversation' } },
  { key: 'examples', what: 'answer an example MAIA gave: Lighter / Deeper (pressed words only), Try this on my page (she proposes it as a passage edit the writer applies), Not this one (sends nothing)',
    controls: ['data-example-lighter', 'data-example-deeper', 'data-example-try-on-page', 'data-example-set-aside-button', 'data-example-bring-back'], reach: { kind: 'conversation' } },
  { key: 'delete-kept-conversation', what: 'Delete a kept opening conversation (Write only; the writing stays)', controls: ['data-delete-opening', 'data-delete-opening-confirm'],
    reach: { kind: 'authorship', ruling: 'Founder ruling 2026-12-15 (Kelly, in session: "Yes, exempt"): deleting a kept conversation is the writer’s own act over their own record and is exempt from the ask-MAIA rule, like Keep my words. MAIA neither offers nor performs it.' } },
  { key: 'keep-my-words', what: 'Add to manuscript: the writer’s own message goes onto their page, exactly as written', controls: ['data-keep-words-button'],
    reach: { kind: 'authorship', ruling: 'Founder ruling 2026-12-01 (Kelly, in session: "Yes, exempt"): Keep my words is the writer’s own act of authorship and is exempt from the ask-MAIA rule. MAIA neither offers nor performs it.' } },
  { key: 'more', what: 'the one quiet More on the stage and in the conversation', controls: ['data-develop-more', 'data-conversation-more'], reach: { kind: 'doorway' } },
  { key: 'tools-size', what: 'resize or fold the All-tools panel under the chapter (layout only; reveals nothing new)', controls: ['data-develop-tools-splitter', 'data-develop-tools-fold'], reach: { kind: 'doorway' } },
];

export const DEVELOP_ASKABLE_DEFECTS = DEVELOP_CAPABILITIES.filter((c) => c.reach.kind === 'defect');
