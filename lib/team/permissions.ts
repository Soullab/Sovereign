// SoulComms — Channel access permissions
// Single source of truth for "can this member access this channel"
// and "can this member administer this channel".
//
// Public channels: members of the channel's Co-Lab (team).
// Private channels: only members of team_channel_members.
// Admin actions: channel owner/admin OR global team_admin/admin role.

import { query } from '@/lib/db/postgres';
import { canActInTeam, canReadTeam } from '@/lib/team/colabTeams';

export type AccessReason = 'not_member' | 'not_found';

export interface ChannelAccessResult {
  allowed: boolean;
  reason?: AccessReason;
}

/**
 * What the caller is about to do with the channel.
 * - 'read':  load messages, decisions or a stream.
 * - 'write': post, edit, delete, capture a decision or task, ask MAIA to
 *            reflect (which posts into the channel).
 */
export type ChannelAccessMode = 'read' | 'write';

/**
 * Gate for read/write access to a channel.
 *
 * - Public channels (is_private = FALSE): the requester must have access to
 *   the channel's Co-Lab. "Public" means public WITHIN the team, never across
 *   teams. Reads use canReadTeam (explicit role, or the documented read-only
 *   accommodation for the legacy default workspace). Writes use canActInTeam
 *   (explicit role only — "no invisible commons").
 * - Private channels: requester must have a row in team_channel_members.
 *   Unchanged.
 *
 * `mode` defaults to 'write', the stricter check, so a caller that forgets to
 * state its intent fails closed.
 *
 * Before 2026-12-05 a public channel was open to any signed-in member who held
 * its id, whatever their team (fix unit F3).
 *
 * Use this in every route that reads or writes channel content.
 * Without it, "private" is purely cosmetic — anyone with a channel ID
 * can hit /messages or /stream directly.
 */
export async function requireChannelAccess(
  channelId: string,
  memberId: string,
  mode: ChannelAccessMode = 'write'
): Promise<ChannelAccessResult> {
  const r = await query<{ is_private: boolean; is_member: boolean; team_id: string | null }>(
    `SELECT
       tc.is_private,
       tc.team_id,
       EXISTS(
         SELECT 1 FROM team_channel_members
         WHERE channel_id = tc.id AND member_id = $2
       ) AS is_member
     FROM team_channels tc
     WHERE tc.id = $1`,
    [channelId, memberId]
  );

  const row = r.rows[0];
  if (!row) return { allowed: false, reason: 'not_found' };
  if (row.is_private) {
    return row.is_member ? { allowed: true } : { allowed: false, reason: 'not_member' };
  }

  // Public channel: public within its Co-Lab only. A channel with no team is
  // not reachable as "public" (team_id is NOT NULL since 20260611000001; this
  // guards any row that predates or escapes that constraint).
  if (!row.team_id) return { allowed: false, reason: 'not_member' };
  const inTeam =
    mode === 'read'
      ? await canReadTeam(memberId, row.team_id)
      : await canActInTeam(memberId, row.team_id);
  return inTeam ? { allowed: true } : { allowed: false, reason: 'not_member' };
}

/**
 * Gate for administrative actions on a channel (member management,
 * visibility changes, settings).
 *
 * Allowed if requester is:
 *   - global team_admin / admin (member.roles), OR
 *   - channel owner / admin (team_channel_members.role)
 */
export async function isChannelAdminOrTeamAdmin(
  requesterId: string,
  channelId: string
): Promise<boolean> {
  // Global team admin
  const teamAdminResult = await query<{ roles: string[] | null }>(
    `SELECT roles FROM members WHERE id = $1`,
    [requesterId]
  );
  const roles = teamAdminResult.rows[0]?.roles ?? [];
  if (Array.isArray(roles) && (roles.includes('team_admin') || roles.includes('admin'))) {
    return true;
  }

  // Channel-level owner/admin
  const channelRoleResult = await query<{ role: string }>(
    `SELECT role FROM team_channel_members WHERE channel_id = $1 AND member_id = $2`,
    [channelId, requesterId]
  );
  const role = channelRoleResult.rows[0]?.role;
  return role === 'owner' || role === 'admin';
}
