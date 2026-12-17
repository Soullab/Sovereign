/**
 * Who may read the Team Library (WU-2 reading, Soullab/Sovereign#2422).
 *
 * Founder ruling 2026-12-05, "Yes, read-only", answering: "Should the Team Library open
 * read-only to admin support, with the founder as the only importer?"
 *
 *   - founder: reads, imports and sets authority states.
 *   - admin_support: reads the list and each source's text. Nothing else.
 *
 * Every read is attributed to the signed-in person and recorded as a 'read' event.
 * Access follows members.admin_role on every request, so revoking the role ends reading
 * at once. This opens no path for MAIA, Jeeves or any model to read the Library: that
 * stays held under #1972 and the Living Council ruling on #2422.
 *
 * Founder 2026-12-16, after "there are no proprietary papers that cant be seen by all of team":
 * "Andrea Fagan and Jondi Whitis should have access", answering whether the team may open the
 * Team Library page. The team's roles, cto and operations, now read it too (Nathan; Debra,
 * Heather, Andrea, Jondi). Reading only: import stays founder-only, and practitioner_admin and
 * tester stay out.
 *
 * Pure module (type-only imports): the proxy's access matrix uses it for the page rule.
 */
import type { AdminRole } from '@/lib/admin/adminAuth';

export const TEAM_LIBRARY_READERS: readonly AdminRole[] = ['founder', 'admin_support', 'cto', 'operations'];

export function canReadTeamLibrary(role: string | null | undefined): boolean {
  return typeof role === 'string' && (TEAM_LIBRARY_READERS as readonly string[]).includes(role);
}
