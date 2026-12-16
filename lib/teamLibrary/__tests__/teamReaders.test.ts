/**
 * Founder 2026-12-16: the team (cto, operations) may open and read the Team Library page.
 * Import stays founder-only; practitioner_admin and tester stay out.
 */
import { canReadTeamLibrary, TEAM_LIBRARY_READERS } from '@/lib/teamLibrary/readers';
import { checkAccess } from '@/config/accessMatrix';

describe('Team Library readers include the team', () => {
  it.each(['founder', 'admin_support', 'cto', 'operations'])('%s may read', (role) => {
    expect(canReadTeamLibrary(role)).toBe(true);
  });

  it.each(['practitioner_admin', 'tester', null, undefined, ''])('%s may not read', (role) => {
    expect(canReadTeamLibrary(role as string | null | undefined)).toBe(false);
  });

  it('the page rule follows the same list', () => {
    for (const role of ['cto', 'operations']) {
      expect(checkAccess('/admin/team-library', 'free', ['member'], true, role).allowed).toBe(true);
    }
    expect(checkAccess('/admin/team-library', 'free', ['member'], true, 'tester').allowed).toBe(false);
    expect(TEAM_LIBRARY_READERS).not.toContain('tester');
  });
});
