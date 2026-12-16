/**
 * Shared storage for team roles (lib/marketing/teamRoles.ts), with no migration.
 *
 * Same pattern as the roadmap's shared progress and the growth panel:
 * - one `ops_tasks` row per person, `category = 'marketing'`, `metadata.source = 'team-roles'`,
 *   keyed by `metadata.memberId`, the answers in `metadata.answers`;
 * - rows are written as `todo` with no due date, so they never appear as founder tasks
 *   (lib/founder/queries.ts also excludes this source);
 * - every write names the version it was based on, under a per-person advisory lock;
 * - every change appends an `ops_activity_log` row naming who changed which answers.
 *   The log records which answers changed, not their text.
 *
 * A person can only ever write their own row: the caller passes the authenticated member id,
 * never a value from the request.
 *
 * Server-only. Never import from a client component.
 */
import { query, transaction } from '@/lib/db/postgres';
import type { AdminRole } from '@/lib/admin/adminAuth';
import { TEAM_ROLE_FIELD_IDS, emptyAnswers, type TeamRoleAnswers } from '@/lib/marketing/teamRoles';

export const TEAM_ROLES_SOURCE = 'team-roles';

export type TeamRoleEntry = {
  /** True for the caller's own entry. */
  mine: boolean;
  /** Display name from the member record; null when none is set. */
  name: string | null;
  /** Admin role at the time of the last change. */
  role: AdminRole | null;
  changedAt: string;
  answers: TeamRoleAnswers;
  /** Version token, given only for the caller's own entry. */
  version?: string;
};

type Row = {
  metadata: {
    memberId?: string;
    answers?: Record<string, unknown>;
    lastChangedBy?: { role?: AdminRole };
  } | null;
  version: string;
  changed_at: string;
  name?: string | null;
};

function answersOf(row: Row): TeamRoleAnswers {
  const out = emptyAnswers();
  const a = row.metadata?.answers ?? {};
  for (const id of TEAM_ROLE_FIELD_IDS) {
    const v = a[id];
    if (typeof v === 'string') out[id] = v;
  }
  return out;
}

function toEntry(row: Row, mine: boolean): TeamRoleEntry {
  const entry: TeamRoleEntry = {
    mine,
    name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : null,
    role: row.metadata?.lastChangedBy?.role ?? null,
    changedAt: row.changed_at,
    answers: answersOf(row),
  };
  if (mine) entry.version = row.version;
  return entry;
}

const SELECT_COLUMNS = `t.metadata, t.updated_at::text AS version, to_json(t.updated_at)#>>'{}' AS changed_at`;

/** Everyone's entries, oldest first, with the caller's own marked. */
export async function readTeamRoles(viewerMemberId: string): Promise<TeamRoleEntry[]> {
  const r = await query<Row>(
    `SELECT ${SELECT_COLUMNS}, m.name
       FROM ops_tasks t
       LEFT JOIN members m ON m.id::text = t.metadata->>'memberId'
      WHERE t.category = 'marketing'
        AND t.metadata->>'source' = $1
        AND t.deleted_at IS NULL
      ORDER BY t.created_at ASC`,
    [TEAM_ROLES_SOURCE],
  );
  return r.rows
    .filter((row) => typeof row.metadata?.memberId === 'string')
    .map((row) => toEntry(row, row.metadata?.memberId === viewerMemberId));
}

export type TeamRoleActor = { memberId: string; role: AdminRole };

export type TeamRoleChangeResult =
  | { ok: true; entry: TeamRoleEntry }
  | { ok: false; conflict: true; current: TeamRoleEntry | null };

/** Saves the actor's own answers against the version they last saw. */
export async function saveOwnTeamRole(
  answers: TeamRoleAnswers,
  expectedVersion: string | null,
  actor: TeamRoleActor,
): Promise<TeamRoleChangeResult> {
  return transaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${TEAM_ROLES_SOURCE}:${actor.memberId}`]);

    const existing = await tx.query<Row & { id: string }>(
      `SELECT t.id, ${SELECT_COLUMNS}, m.name
         FROM ops_tasks t
         LEFT JOIN members m ON m.id::text = t.metadata->>'memberId'
        WHERE t.category = 'marketing'
          AND t.metadata->>'source' = $1
          AND t.metadata->>'memberId' = $2
          AND t.deleted_at IS NULL
        ORDER BY t.created_at ASC
        LIMIT 1
        FOR UPDATE OF t`,
      [TEAM_ROLES_SOURCE, actor.memberId],
    );
    const row = existing.rows[0];

    if ((row?.version ?? null) !== expectedVersion) {
      return { ok: false as const, conflict: true as const, current: row ? toEntry(row, true) : null };
    }

    const before = row ? answersOf(row) : emptyAnswers();
    const changed = TEAM_ROLE_FIELD_IDS.filter((id) => before[id] !== answers[id]);
    const metadata = {
      source: TEAM_ROLES_SOURCE,
      memberId: actor.memberId,
      answers,
      lastChangedBy: { memberId: actor.memberId, role: actor.role },
    };

    let savedId: string;
    if (row) {
      const u = await tx.query<{ id: string }>(
        `UPDATE ops_tasks SET metadata = $2, owner = $3 WHERE id = $1 RETURNING id`,
        [row.id, JSON.stringify(metadata), actor.role],
      );
      savedId = u.rows[0].id;
    } else {
      const i = await tx.query<{ id: string }>(
        `INSERT INTO ops_tasks (title, status, priority, category, owner, created_by, metadata)
         VALUES ('Team role', 'todo', 'normal', 'marketing', $1, $1, $2)
         RETURNING id`,
        [actor.role, JSON.stringify(metadata)],
      );
      savedId = i.rows[0].id;
    }

    await tx.query(
      `INSERT INTO ops_activity_log (entity_type, entity_id, action, details) VALUES ('task', $1, $2, $3)`,
      [
        savedId,
        row ? 'updated' : 'created',
        JSON.stringify({ source: TEAM_ROLES_SOURCE, memberId: actor.memberId, role: actor.role, changed }),
      ],
    );

    const saved = await tx.query<Row>(
      `SELECT ${SELECT_COLUMNS}, m.name
         FROM ops_tasks t
         LEFT JOIN members m ON m.id::text = t.metadata->>'memberId'
        WHERE t.id = $1`,
      [savedId],
    );
    return { ok: true as const, entry: toEntry(saved.rows[0], true) };
  });
}
