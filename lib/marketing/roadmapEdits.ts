/**
 * Team corrections to the roadmap (#2422): stored, attributed, versioned and reversible.
 *
 * Founder ruling relayed 2026-12-10: workspace roles may correct wording, dates and weeks,
 * add, move and retire (never hard-delete); every change attributed and versioned; the plan
 * written in code stays the baseline, with history and "restore original".
 *
 * Storage reuses the founder-ops tables, with no migration, as roadmapState.ts does:
 * - one `ops_tasks` row per corrected item, `category = 'marketing'`,
 *   `metadata.source = 'marketing-roadmap'`, `metadata.kind = 'edit'`, `metadata.roadmapId` = the key,
 *   `metadata.edit` = the current override (null after "restore original");
 * - every change appends an `ops_activity_log` row (who, role, before, after) in the same transaction.
 *
 * Concurrency: the same version check as progress — a stale `expectedVersion` is refused with
 * the current value, so two people can't silently overwrite each other.
 *
 * Server-only. Never import from a client component.
 */
import { query, transaction } from '@/lib/db/postgres';
import { ROADMAP_STATE_SOURCE, type RoadmapActor } from './roadmapState';
import type { EditEntry, EditMap, EditValue } from './roadmapEditsMerge';

type Row = {
  id: string;
  metadata: { roadmapId?: string; edit?: EditValue | null; lastChangedBy?: { role?: string } } | null;
  version: string;
  changed_at: string;
};

const SELECT_COLUMNS = `id, metadata, updated_at::text AS version, to_json(updated_at)#>>'{}' AS changed_at`;

function toEntry(row: Row): EditEntry {
  return {
    version: row.version,
    changedAt: row.changed_at,
    changedByRole: row.metadata?.lastChangedBy?.role ?? null,
    value: row.metadata?.edit ?? null,
  };
}

export async function readRoadmapEdits(): Promise<EditMap> {
  const r = await query<Row>(
    `SELECT ${SELECT_COLUMNS}
       FROM ops_tasks
      WHERE category = 'marketing'
        AND metadata->>'source' = $1
        AND metadata->>'kind' = 'edit'
        AND deleted_at IS NULL`,
    [ROADMAP_STATE_SOURCE],
  );
  const out: EditMap = {};
  for (const row of r.rows) {
    const key = row.metadata?.roadmapId;
    if (key) out[key] = toEntry(row);
  }
  return out;
}

/** Items the team has added (plan tasks and strategy rows together) are capped. */
export const MAX_ADDED_ROWS = 300;

export async function countAddedEdits(): Promise<number> {
  const r = await query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM ops_tasks
      WHERE category = 'marketing'
        AND metadata->>'source' = $1
        AND metadata->>'kind' = 'edit'
        AND metadata->>'roadmapId' LIKE '%added-%'
        AND deleted_at IS NULL`,
    [ROADMAP_STATE_SOURCE],
  );
  return Number(r.rows[0]?.n ?? 0);
}

export type EditChange = {
  key: string;
  /** Human label for the ops board and the history, e.g. "Plan task: Draft the brand guide". */
  label: string;
  value: EditValue | null;
  expectedVersion: string | null;
};

export type EditResult =
  | { ok: true; entry: EditEntry }
  | { ok: false; conflict: true; current: EditEntry | null };

export async function applyRoadmapEdit(change: EditChange, actor: RoadmapActor): Promise<EditResult> {
  return transaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${ROADMAP_STATE_SOURCE}:edit:${change.key}`]);

    const existing = await tx.query<Row>(
      `SELECT ${SELECT_COLUMNS}
         FROM ops_tasks
        WHERE category = 'marketing'
          AND metadata->>'source' = $1
          AND metadata->>'kind' = 'edit'
          AND metadata->>'roadmapId' = $2
          AND deleted_at IS NULL
        ORDER BY created_at ASC
        LIMIT 1
        FOR UPDATE`,
      [ROADMAP_STATE_SOURCE, change.key],
    );
    const row = existing.rows[0];

    if ((row?.version ?? null) !== change.expectedVersion) {
      return { ok: false as const, conflict: true as const, current: row ? toEntry(row) : null };
    }

    const before = row ? toEntry(row).value : null;
    const metadata = {
      source: ROADMAP_STATE_SOURCE,
      kind: 'edit',
      roadmapId: change.key,
      edit: change.value,
      lastChangedBy: { memberId: actor.memberId, role: actor.role },
    };

    let saved: Row;
    if (row) {
      const u = await tx.query<Row>(
        `UPDATE ops_tasks SET title = $2, owner = $3, metadata = $4 WHERE id = $1 RETURNING ${SELECT_COLUMNS}`,
        [row.id, change.label, actor.role, JSON.stringify(metadata)],
      );
      saved = u.rows[0];
    } else {
      const i = await tx.query<Row>(
        `INSERT INTO ops_tasks (title, status, priority, category, owner, created_by, metadata)
         VALUES ($1, 'todo', 'normal', 'marketing', $2, $2, $3)
         RETURNING ${SELECT_COLUMNS}`,
        [change.label, actor.role, JSON.stringify(metadata)],
      );
      saved = i.rows[0];
    }

    await tx.query(
      `INSERT INTO ops_activity_log (entity_type, entity_id, action, details) VALUES ('task', $1, $2, $3)`,
      [
        saved.id,
        row ? 'updated' : 'created',
        JSON.stringify({
          source: ROADMAP_STATE_SOURCE,
          kind: 'edit',
          roadmapId: change.key,
          title: change.label,
          memberId: actor.memberId,
          role: actor.role,
          before,
          after: change.value,
        }),
      ],
    );

    return { ok: true as const, entry: toEntry(saved) };
  });
}

export type HistoryItem = {
  at: string;
  role: string | null;
  before: EditValue | null;
  after: EditValue | null;
};

/** Every recorded change to one item, newest first. Roles only: no names or member ids leave the server. */
export async function readEditHistory(key: string, limit = 50): Promise<HistoryItem[]> {
  const r = await query<{ at: string; details: { role?: string; before?: EditValue | null; after?: EditValue | null } }>(
    `SELECT to_json(l.created_at)#>>'{}' AS at, l.details
       FROM ops_activity_log l
       JOIN ops_tasks t ON t.id = l.entity_id
      WHERE l.entity_type = 'task'
        AND t.category = 'marketing'
        AND t.metadata->>'source' = $1
        AND t.metadata->>'kind' = 'edit'
        AND t.metadata->>'roadmapId' = $2
      ORDER BY l.created_at DESC
      LIMIT $3`,
    [ROADMAP_STATE_SOURCE, key, limit],
  );
  return r.rows.map((x) => ({
    at: x.at,
    role: x.details?.role ?? null,
    before: x.details?.before ?? null,
    after: x.details?.after ?? null,
  }));
}
