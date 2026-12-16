/**
 * Shared progress for the Strategic Marketing Roadmap (MKT-CC-01, under SOULLAB-MARKETING-01 #2422).
 *
 * Planning notes only. A task checkmark or a Studio status never stands in for a Studio's release
 * authority, which stays with that Studio's owner issue.
 *
 * Storage reuses the founder-ops tables, with no migration:
 * - one `ops_tasks` row per roadmap task or Studio, `category = 'marketing'`,
 *   `metadata.source = 'marketing-roadmap'`, `metadata.roadmapId` = the stable id;
 * - every change appends an `ops_activity_log` row (who, role, before, after) in the same transaction.
 *
 * Concurrency: every write names the version it was based on (`updated_at` as text, or null for
 * "no row yet"). A transaction-scoped advisory lock serializes writers per item, and a stale
 * version is refused, so two people can't silently overwrite each other.
 *
 * Server-only. Never import from a client component.
 */
import { query, transaction } from '@/lib/db/postgres';
import type { AdminRole } from '@/lib/admin/adminAuth';
import type { PlanningStatus } from '@/lib/marketing/strategicRoadmap2027';

export const ROADMAP_STATE_SOURCE = 'marketing-roadmap';

export type RoadmapItemKind = 'task' | 'studio';

export type RoadmapEntry = {
  /** Opaque version token; send it back unchanged with the next write. */
  version: string;
  changedAt: string;
  changedByRole: AdminRole | null;
};

export type TaskEntry = RoadmapEntry & { done: boolean };
export type StudioEntry = RoadmapEntry & { status: PlanningStatus };

export type RoadmapState = {
  tasks: Record<string, TaskEntry>;
  studios: Record<string, StudioEntry>;
};

export type RoadmapActor = { memberId: string; role: AdminRole };

export type RoadmapChange =
  | { kind: 'task'; id: string; title: string; done: boolean; expectedVersion: string | null; via?: 'browser-import' }
  | { kind: 'studio'; id: string; title: string; status: PlanningStatus; expectedVersion: string | null; via?: 'browser-import' };

export type ChangeResult =
  | { ok: true; entry: TaskEntry | StudioEntry }
  | { ok: false; conflict: true; current: TaskEntry | StudioEntry | null };

type Row = {
  status: string;
  metadata: {
    kind?: RoadmapItemKind;
    roadmapId?: string;
    planningStatus?: PlanningStatus;
    lastChangedBy?: { role?: AdminRole };
  } | null;
  version: string;
  changed_at: string;
};

function toEntry(row: Row): TaskEntry | StudioEntry {
  const base: RoadmapEntry = {
    version: row.version,
    changedAt: row.changed_at,
    changedByRole: row.metadata?.lastChangedBy?.role ?? null,
  };
  return row.metadata?.kind === 'studio'
    ? { ...base, status: row.metadata?.planningStatus ?? 'unassessed' }
    : { ...base, done: row.status === 'done' };
}

const SELECT_COLUMNS = `status, metadata, updated_at::text AS version, to_json(updated_at)#>>'{}' AS changed_at`;

export async function readRoadmapState(): Promise<RoadmapState> {
  const r = await query<Row>(
    `SELECT ${SELECT_COLUMNS}
       FROM ops_tasks
      WHERE category = 'marketing'
        AND metadata->>'source' = $1
        -- Progress rows only: corrections ('edit') and Co-Lab decision links ('decision-link')
        -- share this source and are read by their own modules.
        AND COALESCE(metadata->>'kind', 'task') IN ('task', 'studio')
        AND deleted_at IS NULL`,
    [ROADMAP_STATE_SOURCE],
  );
  const state: RoadmapState = { tasks: {}, studios: {} };
  for (const row of r.rows) {
    const id = row.metadata?.roadmapId;
    if (!id) continue;
    const entry = toEntry(row);
    if (row.metadata?.kind === 'studio') state.studios[id] = entry as StudioEntry;
    else state.tasks[id] = entry as TaskEntry;
  }
  return state;
}

export async function applyRoadmapChange(change: RoadmapChange, actor: RoadmapActor): Promise<ChangeResult> {
  return transaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `${ROADMAP_STATE_SOURCE}:${change.kind}:${change.id}`,
    ]);

    const existing = await tx.query<Row & { id: string }>(
      `SELECT id, ${SELECT_COLUMNS}
         FROM ops_tasks
        WHERE category = 'marketing'
          AND metadata->>'source' = $1
          AND metadata->>'kind' = $2
          AND metadata->>'roadmapId' = $3
          AND deleted_at IS NULL
        ORDER BY created_at ASC
        LIMIT 1
        FOR UPDATE`,
      [ROADMAP_STATE_SOURCE, change.kind, change.id],
    );
    const row = existing.rows[0];

    if ((row?.version ?? null) !== change.expectedVersion) {
      return { ok: false as const, conflict: true as const, current: row ? toEntry(row) : null };
    }

    const before = row ? toEntry(row) : null;
    const lastChangedBy = { memberId: actor.memberId, role: actor.role };
    const taskStatus = change.kind === 'task' ? (change.done ? 'done' : 'todo') : 'todo';
    const metadata = {
      source: ROADMAP_STATE_SOURCE,
      kind: change.kind,
      roadmapId: change.id,
      ...(change.kind === 'studio' ? { planningStatus: change.status } : {}),
      lastChangedBy,
    };

    let saved: Row & { id: string };
    if (row) {
      const u = await tx.query<Row & { id: string }>(
        `UPDATE ops_tasks
            SET title = $2,
                status = $3,
                state_changed_at = CASE WHEN status <> $3 THEN NOW() ELSE state_changed_at END,
                owner = $4,
                metadata = $5
          WHERE id = $1
        RETURNING id, ${SELECT_COLUMNS}`,
        [row.id, change.title, taskStatus, actor.role, JSON.stringify(metadata)],
      );
      saved = u.rows[0];
    } else {
      const i = await tx.query<Row & { id: string }>(
        `INSERT INTO ops_tasks (title, status, priority, category, owner, created_by, metadata)
         VALUES ($1, $2, 'normal', 'marketing', $3, $3, $4)
         RETURNING id, ${SELECT_COLUMNS}`,
        [change.title, taskStatus, actor.role, JSON.stringify(metadata)],
      );
      saved = i.rows[0];
    }

    const after = toEntry(saved);
    await tx.query(
      `INSERT INTO ops_activity_log (entity_type, entity_id, action, details) VALUES ('task', $1, $2, $3)`,
      [
        saved.id,
        row ? 'status_changed' : 'created',
        JSON.stringify({
          source: ROADMAP_STATE_SOURCE,
          kind: change.kind,
          roadmapId: change.id,
          title: change.title,
          memberId: actor.memberId,
          role: actor.role,
          before: before && ('done' in before ? { done: before.done } : { status: before.status }),
          after: 'done' in after ? { done: after.done } : { status: after.status },
          ...(change.via ? { via: change.via } : {}),
        }),
      ],
    );

    return { ok: true as const, entry: after };
  });
}
