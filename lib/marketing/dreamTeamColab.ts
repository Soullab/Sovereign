/**
 * The Dream Team workspace's doorway into Co-Lab, and the links between roadmap tasks and
 * Co-Lab decisions (#2422; founder "do all", 2026-12-16).
 *
 * Principle (founder ruling, 2026-12-16): Co-Lab holds the conversation and the decisions;
 * the roadmap holds the plan; the two are LINKED, never merged. Nothing here copies a decision
 * into the roadmap or a task into Co-Lab. A link is a pointer: roadmap task id → decision id.
 *
 * The channel is the private-or-public channel with slug `dream-team` in Team Soullab (the
 * Co-Lab flagged `is_admin_workspace`). It is created by a person in Co-Lab, never by code.
 *
 * Access: workspace roles (members.admin_role) and Co-Lab membership are separate lists. A
 * workspace member sees the channel's name, decisions and decision titles ONLY when Co-Lab
 * itself would let them into the channel: an explicit role in Team Soullab AND channel access
 * (`requireChannelAccess(..., 'write')`, which for a private channel means channel membership).
 * The default-team read accommodation in canReadTeam is deliberately not used.
 *
 * Storage for links reuses the founder-ops tables with no migration, as roadmapState.ts does:
 * one `ops_tasks` row per linked roadmap task, `category = 'marketing'`,
 * `metadata.source = 'marketing-roadmap'`, `metadata.kind = 'decision-link'`,
 * `metadata.roadmapId` = the task id, `metadata.decisionId` = the decision (null once unlinked);
 * every change appends an `ops_activity_log` row in the same transaction, and writes are
 * version-checked so two people can't silently overwrite each other.
 *
 * Server-only. Never import from a client component.
 */
import { query, transaction } from '@/lib/db/postgres';
import { getAdminTeamId, canActInTeam } from '@/lib/team/colabTeams';
import { requireChannelAccess } from '@/lib/team/permissions';
import { ROADMAP_STATE_SOURCE, type RoadmapActor } from './roadmapState';

export const DREAM_TEAM_CHANNEL_SLUG = 'dream-team';
export const DECISION_LINK_KIND = 'decision-link';
const MAX_DECISIONS = 50;

export type ColabDecision = {
  id: string;
  title: string;
  createdAt: string;
  capturedByName: string | null;
  /** Co-Lab tasks made from this decision (studio_tasks), shown as a count only. */
  colabTaskCount: number;
};

export type DreamTeamColab =
  | { state: 'no_channel' }
  | { state: 'not_member' }
  | {
      state: 'open';
      teamId: string;
      channel: { id: string; slug: string; name: string; isPrivate: boolean };
      decisions: ColabDecision[];
    };

type ChannelRow = { id: string; slug: string; name: string; is_private: boolean };

async function findChannel(): Promise<{ teamId: string; channel: ChannelRow } | null> {
  const teamId = await getAdminTeamId();
  if (!teamId) return null;
  const r = await query<ChannelRow>(
    `SELECT id, slug, name, is_private FROM team_channels WHERE team_id = $1 AND slug = $2 LIMIT 1`,
    [teamId, DREAM_TEAM_CHANNEL_SLUG],
  );
  const channel = r.rows[0];
  return channel ? { teamId, channel } : null;
}

/** True only when Co-Lab itself would let this member act in the Dream Team channel. */
async function memberMayEnter(memberId: string, teamId: string, channelId: string): Promise<boolean> {
  if (!(await canActInTeam(memberId, teamId))) return false;
  return (await requireChannelAccess(channelId, memberId, 'write')).allowed;
}

export async function readDreamTeamColab(memberId: string): Promise<DreamTeamColab> {
  const found = await findChannel();
  if (!found) return { state: 'no_channel' };
  const { teamId, channel } = found;
  if (!(await memberMayEnter(memberId, teamId, channel.id))) return { state: 'not_member' };

  const r = await query<{ id: string; title: string; created_at: string; captured_by_name: string | null; task_count: number }>(
    `SELECT d.id, d.title, to_json(d.created_at)#>>'{}' AS created_at,
            cap.name AS captured_by_name,
            (SELECT COUNT(*)::int FROM studio_tasks t WHERE t.source_decision_id = d.id) AS task_count
       FROM studio_decisions d
       LEFT JOIN members cap ON cap.id = d.captured_by_member_id
      WHERE d.source_channel_id = $1
      ORDER BY d.created_at DESC
      LIMIT ${MAX_DECISIONS}`,
    [channel.id],
  );

  return {
    state: 'open',
    teamId,
    channel: { id: channel.id, slug: channel.slug, name: channel.name, isPrivate: channel.is_private },
    decisions: r.rows.map((row) => ({
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      capturedByName: row.captured_by_name,
      colabTaskCount: row.task_count ?? 0,
    })),
  };
}

// ── Links ────────────────────────────────────────────────────────────────────

export type DecisionLinkEntry = {
  /** Opaque version token; send it back unchanged with the next write. */
  version: string;
  changedAt: string;
  changedByRole: string | null;
  decisionId: string | null;
};

/** roadmap task id → link. Unlinked rows (decisionId null) are kept so versions stay honest. */
export type DecisionLinkMap = Record<string, DecisionLinkEntry>;

type LinkRow = {
  id: string;
  metadata: { roadmapId?: string; decisionId?: string | null; lastChangedBy?: { role?: string } } | null;
  version: string;
  changed_at: string;
};

const LINK_COLUMNS = `id, metadata, updated_at::text AS version, to_json(updated_at)#>>'{}' AS changed_at`;

function toLink(row: LinkRow): DecisionLinkEntry {
  return {
    version: row.version,
    changedAt: row.changed_at,
    changedByRole: row.metadata?.lastChangedBy?.role ?? null,
    decisionId: row.metadata?.decisionId ?? null,
  };
}

export async function readDecisionLinks(): Promise<DecisionLinkMap> {
  const r = await query<LinkRow>(
    `SELECT ${LINK_COLUMNS}
       FROM ops_tasks
      WHERE category = 'marketing'
        AND metadata->>'source' = $1
        AND metadata->>'kind' = $2
        AND deleted_at IS NULL`,
    [ROADMAP_STATE_SOURCE, DECISION_LINK_KIND],
  );
  const out: DecisionLinkMap = {};
  for (const row of r.rows) {
    const id = row.metadata?.roadmapId;
    if (id) out[id] = toLink(row);
  }
  return out;
}

/**
 * What a reader may see of the links: a link to a decision they can't open shows only that a
 * link exists (decisionId withheld), so a private channel's decision ids never leave Co-Lab.
 */
export function visibleLinks(links: DecisionLinkMap, colab: DreamTeamColab): Record<string, DecisionLinkEntry & { hidden?: true }> {
  const known = colab.state === 'open' ? new Set(colab.decisions.map((d) => d.id)) : new Set<string>();
  const out: Record<string, DecisionLinkEntry & { hidden?: true }> = {};
  for (const [taskId, link] of Object.entries(links)) {
    if (!link.decisionId) {
      out[taskId] = link;
    } else if (known.has(link.decisionId)) {
      out[taskId] = link;
    } else {
      out[taskId] = { ...link, decisionId: null, hidden: true };
    }
  }
  return out;
}

export type LinkChange = { taskId: string; taskTitle: string; decisionId: string | null; expectedVersion: string | null };

export type LinkResult =
  | { ok: true; entry: DecisionLinkEntry }
  | { ok: false; conflict: true; current: DecisionLinkEntry | null }
  | { ok: false; refused: string };

/**
 * Link (or unlink, decisionId null) one roadmap task to one Dream Team decision.
 * The actor must be able to enter the channel, and the decision must come from it.
 */
export async function applyDecisionLink(change: LinkChange, actor: RoadmapActor): Promise<LinkResult> {
  const found = await findChannel();
  if (!found) return { ok: false, refused: 'There is no Dream Team channel in Co-Lab yet.' };
  if (!(await memberMayEnter(actor.memberId, found.teamId, found.channel.id))) {
    return { ok: false, refused: 'Linking needs a place in the Dream Team channel in Co-Lab.' };
  }

  if (change.decisionId !== null) {
    const d = await query<{ id: string }>(
      `SELECT id FROM studio_decisions WHERE id = $1 AND source_channel_id = $2`,
      [change.decisionId, found.channel.id],
    );
    if (!d.rows[0]) return { ok: false, refused: 'That decision is not in the Dream Team channel.' };
  }

  return transaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `${ROADMAP_STATE_SOURCE}:${DECISION_LINK_KIND}:${change.taskId}`,
    ]);

    const existing = await tx.query<LinkRow>(
      `SELECT ${LINK_COLUMNS}
         FROM ops_tasks
        WHERE category = 'marketing'
          AND metadata->>'source' = $1
          AND metadata->>'kind' = $2
          AND metadata->>'roadmapId' = $3
          AND deleted_at IS NULL
        ORDER BY created_at ASC
        LIMIT 1
        FOR UPDATE`,
      [ROADMAP_STATE_SOURCE, DECISION_LINK_KIND, change.taskId],
    );
    const row = existing.rows[0];

    if ((row?.version ?? null) !== change.expectedVersion) {
      return { ok: false as const, conflict: true as const, current: row ? toLink(row) : null };
    }

    const before = row ? toLink(row) : null;
    const metadata = {
      source: ROADMAP_STATE_SOURCE,
      kind: DECISION_LINK_KIND,
      roadmapId: change.taskId,
      decisionId: change.decisionId,
      lastChangedBy: { memberId: actor.memberId, role: actor.role },
    };
    const title = `Co-Lab decision link: ${change.taskTitle}`.slice(0, 500);

    let saved: LinkRow;
    if (row) {
      const u = await tx.query<LinkRow>(
        `UPDATE ops_tasks SET title = $2, owner = $3, metadata = $4 WHERE id = $1 RETURNING ${LINK_COLUMNS}`,
        [row.id, title, actor.role, JSON.stringify(metadata)],
      );
      saved = u.rows[0];
    } else {
      const i = await tx.query<LinkRow>(
        `INSERT INTO ops_tasks (title, status, priority, category, owner, created_by, metadata)
         VALUES ($1, 'todo', 'normal', 'marketing', $2, $2, $3)
         RETURNING ${LINK_COLUMNS}`,
        [title, actor.role, JSON.stringify(metadata)],
      );
      saved = i.rows[0];
    }

    await tx.query(
      `INSERT INTO ops_activity_log (entity_type, entity_id, action, details) VALUES ('task', $1, $2, $3)`,
      [
        saved.id,
        // ops_activity_log.action is a fixed set (created, updated, status_changed, deleted);
        // what happened to the link is told in details.event.
        row ? 'updated' : 'created',
        JSON.stringify({
          source: ROADMAP_STATE_SOURCE,
          event: change.decisionId ? 'decision_linked' : 'decision_unlinked',
          kind: DECISION_LINK_KIND,
          roadmapId: change.taskId,
          memberId: actor.memberId,
          role: actor.role,
          before: before ? { decisionId: before.decisionId } : null,
          // Ids only: a private channel's decision wording stays in Co-Lab.
          after: { decisionId: change.decisionId },
        }),
      ],
    );

    return { ok: true as const, entry: toLink(saved) };
  });
}
