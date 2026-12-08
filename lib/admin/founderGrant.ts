/**
 * Who may make or unmake a founder (SOULLAB-MARKETING-01 #2422, LCC-2 acceptance
 * finding F1, founder direction "Fix founder grants", 2026-12-05).
 *
 * The `founder` admin role carries the founder's private finances (income model,
 * LCC-2) and the last word on platform authority. Before this rule, any owner (founder
 * or CTO), and on one route anyone with the shared admin password, could set
 * `admin_role = 'founder'` on any member, themselves included, which defeats every
 * founder-only boundary.
 *
 * Rule: only a signed-in founder may grant `founder` or change the role of someone who
 * is a founder now. An unknown actor role is refused (fail closed). Other grants are
 * unchanged.
 */
import type { AdminRole } from './adminAuth';

export const FOUNDER_ONLY_GRANT_MESSAGE =
  'Only a signed-in founder can make someone a founder or change a founder’s role.';

/** Returns a refusal message, or null when the change may go ahead. */
export function founderGrantRefusal(
  actorRole: AdminRole | null | undefined,
  oldRole: AdminRole | null,
  newRole: AdminRole | null,
): string | null {
  const touchesFounder = oldRole === 'founder' || newRole === 'founder';
  if (!touchesFounder) return null;
  if (oldRole === newRole) return null; // no change
  return actorRole === 'founder' ? null : FOUNDER_ONLY_GRANT_MESSAGE;
}
