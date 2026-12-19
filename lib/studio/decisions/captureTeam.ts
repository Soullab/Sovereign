/**
 * Which Co-lab tag, if any, a practice Decision may carry when it is captured.
 * Mirrors the server rule in app/api/studio/decisions/route.ts (no role, or viewer,
 * cannot capture). The server stays the authority; this only stops a stale browser-side
 * tag from blocking a member who is otherwise fine.
 */
export interface CaptureTeamOption {
  id: string;
  role?: string | null;
}

const CAPTURE_ROLES = ['owner', 'admin', 'member'];

/**
 * @param stored the teamId remembered in this browser
 * @param teams  the member's current teams, or null when that list could not be read
 *               (then the stored id is kept and the server decides)
 */
export function pickCaptureTeamId(stored: string | null | undefined, teams: CaptureTeamOption[] | null): string | null {
  if (!stored) return null;
  if (teams === null) return stored;
  const team = teams.find(t => t.id === stored);
  return team && team.role && CAPTURE_ROLES.includes(team.role) ? stored : null;
}

/** Ends a message with sentence punctuation so another sentence can follow it (no double stop). */
export function endWithStop(message: string): string {
  const m = message.trim();
  return /[.!?…]["')\]]?$/.test(m) ? m : `${m}.`;
}
