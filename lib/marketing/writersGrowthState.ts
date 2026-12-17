/**
 * Shared targets and observed counts for the Writer's Studio growth panel (MKT-CC-02 R1).
 *
 * Same storage and safety pattern as the roadmap's shared progress (MKT-CC-01,
 * lib/marketing/roadmapState.ts), with no migration:
 * - one `ops_tasks` row per metric, `category = 'marketing'`, `metadata.source = 'writers-growth'`,
 *   `metadata.metricId` = the stable id from lib/marketing/writersGrowth.ts, and the figures in
 *   `metadata.target` / `metadata.actual`;
 * - every change appends an `ops_activity_log` row (who, role, before, after) in the same transaction;
 * - every write names the version it was based on, under a per-metric advisory lock, so a stale
 *   write is refused rather than silently overwriting someone else's figure.
 *
 * Planning figures only. No member data is read or written here, and no financial figures beyond
 * the planning price belong in these rows (the panel is visible to the operations role).
 *
 * Server-only. Never import from a client component.
 */
import { query, transaction } from '@/lib/db/postgres';
import type { AdminRole } from '@/lib/admin/adminAuth';

export const GROWTH_STATE_SOURCE = 'writers-growth';

export type GrowthEntry = {
  /** Opaque version token; send it back unchanged with the next write. */
  version: string;
  changedAt: string;
  changedByRole: AdminRole | null;
  target: number | null;
  actual: number | null;
};

export type GrowthState = { metrics: Record<string, GrowthEntry> };

export type GrowthActor = { memberId: string; role: AdminRole };

export type GrowthChange = {
  id: string;
  title: string;
  target: number | null;
  actual: number | null;
  expectedVersion: string | null;
};

export type GrowthChangeResult =
  | { ok: true; entry: GrowthEntry }
  | { ok: false; conflict: true; current: GrowthEntry | null };

type Row = {
  metadata: {
    metricId?: string;
    target?: number | null;
    actual?: number | null;
    lastChangedBy?: { role?: AdminRole };
  } | null;
  version: string;
  changed_at: string;
};

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function toEntry(row: Row): GrowthEntry {
  return {
    version: row.version,
    changedAt: row.changed_at,
    changedByRole: row.metadata?.lastChangedBy?.role ?? null,
    target: num(row.metadata?.target),
    actual: num(row.metadata?.actual),
  };
}

const SELECT_COLUMNS = `metadata, updated_at::text AS version, to_json(updated_at)#>>'{}' AS changed_at`;

export async function readGrowthState(): Promise<GrowthState> {
  const r = await query<Row>(
    `SELECT ${SELECT_COLUMNS}
       FROM ops_tasks
      WHERE category = 'marketing'
        AND metadata->>'source' = $1
        AND deleted_at IS NULL`,
    [GROWTH_STATE_SOURCE],
  );
  const state: GrowthState = { metrics: {} };
  for (const row of r.rows) {
    const id = row.metadata?.metricId;
    if (id) state.metrics[id] = toEntry(row);
  }
  return state;
}

export async function applyGrowthChange(change: GrowthChange, actor: GrowthActor): Promise<GrowthChangeResult> {
  return transaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${GROWTH_STATE_SOURCE}:${change.id}`]);

    const existing = await tx.query<Row & { id: string }>(
      `SELECT id, ${SELECT_COLUMNS}
         FROM ops_tasks
        WHERE category = 'marketing'
          AND metadata->>'source' = $1
          AND metadata->>'metricId' = $2
          AND deleted_at IS NULL
        ORDER BY created_at ASC
        LIMIT 1
        FOR UPDATE`,
      [GROWTH_STATE_SOURCE, change.id],
    );
    const row = existing.rows[0];

    if ((row?.version ?? null) !== change.expectedVersion) {
      return { ok: false as const, conflict: true as const, current: row ? toEntry(row) : null };
    }

    const before = row ? toEntry(row) : null;
    const metadata = {
      source: GROWTH_STATE_SOURCE,
      metricId: change.id,
      target: change.target,
      actual: change.actual,
      lastChangedBy: { memberId: actor.memberId, role: actor.role },
    };

    let saved: Row & { id: string };
    if (row) {
      const u = await tx.query<Row & { id: string }>(
        `UPDATE ops_tasks
            SET title = $2,
                owner = $3,
                metadata = $4
          WHERE id = $1
        RETURNING id, ${SELECT_COLUMNS}`,
        [row.id, change.title, actor.role, JSON.stringify(metadata)],
      );
      saved = u.rows[0];
    } else {
      const i = await tx.query<Row & { id: string }>(
        `INSERT INTO ops_tasks (title, status, priority, category, owner, created_by, metadata)
         VALUES ($1, 'todo', 'normal', 'marketing', $2, $2, $3)
         RETURNING id, ${SELECT_COLUMNS}`,
        [change.title, actor.role, JSON.stringify(metadata)],
      );
      saved = i.rows[0];
    }

    const after = toEntry(saved);
    await tx.query(
      `INSERT INTO ops_activity_log (entity_type, entity_id, action, details) VALUES ('task', $1, $2, $3)`,
      [
        saved.id,
        row ? 'updated' : 'created',
        JSON.stringify({
          source: GROWTH_STATE_SOURCE,
          metricId: change.id,
          title: change.title,
          memberId: actor.memberId,
          role: actor.role,
          before: before && { target: before.target, actual: before.actual },
          after: { target: after.target, actual: after.actual },
        }),
      ],
    );

    return { ok: true as const, entry: after };
  });
}
