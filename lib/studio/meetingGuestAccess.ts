/**
 * Who sees which Studio shell (#1895, F3).
 *
 * A meeting review is opened by being one of its participants (or an approved reviewer),
 * never by having a practice. A signed-in member without a practice gets a plain meeting
 * shell; the meeting route itself decides whether they may see the meeting. Every other
 * Studio page still requires a practice: the practice shell never renders for a member
 * without one.
 *
 * Pure decisions only, so the rule is testable with fictional roles.
 */

const MEETING_REVIEW_PATH = /^\/studio\/encounters\/[^/]+\/meeting\/?$/;

export function isMeetingReviewPath(pathname: string | null | undefined): boolean {
  return MEETING_REVIEW_PATH.test(pathname ?? '');
}

/** What the server's whoami check said about the signed-in person. */
export type WhoamiResult = 'practitioner' | 'member_without_practice' | 'signed_out' | 'check_failed';

/** What the layout does with that answer on this page. */
export type StudioAccessDecision = 'practice_shell' | 'meeting_guest' | 'sign_in' | 'create_practice';

export function decideStudioAccess(whoami: WhoamiResult, pathname: string | null | undefined): StudioAccessDecision {
  if (whoami === 'signed_out') return 'sign_in';
  if (whoami === 'practitioner') return 'practice_shell';
  return isMeetingReviewPath(pathname) ? 'meeting_guest' : 'create_practice';
}

/** Which shell renders, given the layout's state. */
export type StudioShell = 'loading' | 'minimal' | 'practice';

export function studioShellFor(state: {
  checking: boolean;
  meetingGuest: boolean;
  pathname: string | null | undefined;
  isCreatePage: boolean;
}): StudioShell {
  const onMeeting = isMeetingReviewPath(state.pathname);
  // A meeting guest who navigates on to another Studio page waits on the loader until the
  // check for that page redirects them.
  if ((state.checking || (state.meetingGuest && !onMeeting)) && !state.isCreatePage) return 'loading';
  if (state.isCreatePage || (state.meetingGuest && onMeeting)) return 'minimal';
  return 'practice';
}
