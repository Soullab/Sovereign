/**
 * F3 (#1895): meeting participation must not require practitioner status, and
 * practitioner-only capabilities stay practitioner-only. Fictional roles only.
 */
import {
  decideStudioAccess,
  isMeetingReviewPath,
  studioShellFor,
} from '@/lib/studio/meetingGuestAccess';

const MEETING = '/studio/encounters/11111111-2222-3333-4444-555555555555/meeting';

describe('which paths are a meeting review', () => {
  it.each([MEETING, `${MEETING}/`])('%s is a meeting review', (p) => {
    expect(isMeetingReviewPath(p)).toBe(true);
  });

  it.each([
    '/studio',
    '/studio/clients',
    '/studio/encounters/abc',
    '/studio/encounters/abc/transcript',
    `${MEETING}/edit`,
    `/x${MEETING}`,
    '',
    null,
    undefined,
  ])('%s is not', (p) => {
    expect(isMeetingReviewPath(p as string | null | undefined)).toBe(false);
  });
});

describe('an ordinary team member without a practice', () => {
  it('opens a meeting review in the plain meeting shell', () => {
    expect(decideStudioAccess('member_without_practice', MEETING)).toBe('meeting_guest');
  });

  it('is sent to set up a practice from every other Studio page', () => {
    for (const p of ['/studio', '/studio/clients', '/studio/sessions', '/studio/encounters/abc']) {
      expect(decideStudioAccess('member_without_practice', p)).toBe('create_practice');
    }
  });

  it('still reaches the meeting shell when the whoami check fails', () => {
    expect(decideStudioAccess('check_failed', MEETING)).toBe('meeting_guest');
    expect(decideStudioAccess('check_failed', '/studio/clients')).toBe('create_practice');
  });

  it('never sees the practice shell, even after moving on from a meeting', () => {
    expect(studioShellFor({ checking: false, meetingGuest: true, pathname: MEETING, isCreatePage: false })).toBe('minimal');
    expect(studioShellFor({ checking: false, meetingGuest: true, pathname: '/studio/clients', isCreatePage: false })).toBe('loading');
    expect(studioShellFor({ checking: false, meetingGuest: true, pathname: '/studio', isCreatePage: false })).toBe('loading');
  });
});

describe('a practitioner', () => {
  it('keeps the full practice shell everywhere, meetings included', () => {
    expect(decideStudioAccess('practitioner', MEETING)).toBe('practice_shell');
    expect(decideStudioAccess('practitioner', '/studio/clients')).toBe('practice_shell');
    expect(studioShellFor({ checking: false, meetingGuest: false, pathname: MEETING, isCreatePage: false })).toBe('practice');
  });
});

describe('a signed-out visitor', () => {
  it('is sent to sign in, meeting or not', () => {
    expect(decideStudioAccess('signed_out', MEETING)).toBe('sign_in');
    expect(decideStudioAccess('signed_out', '/studio')).toBe('sign_in');
  });
});

describe('while the check is running', () => {
  it('shows the loader, except on the create page', () => {
    expect(studioShellFor({ checking: true, meetingGuest: false, pathname: MEETING, isCreatePage: false })).toBe('loading');
    expect(studioShellFor({ checking: true, meetingGuest: false, pathname: '/studio/create', isCreatePage: true })).toBe('minimal');
  });
});
