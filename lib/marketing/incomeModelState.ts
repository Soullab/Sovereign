/**
 * Saved income-model scenarios, shared between admins (SOULLAB-MARKETING-01 #2422).
 *
 * Planning notes only: a saved scenario is never a price decision, a forecast or
 * release authority.
 *
 * Storage reuses the founder-ops tables, with no migration, exactly as the roadmap does
 * (lib/marketing/roadmapState.ts):
 * - one `ops_tasks` row per scenario, `category = 'marketing'`,
 *   `metadata.source = 'income-model'`, holding `name`, `note` and validated `inputs`;
 * - status stays 'todo' with no due date, so it never shows as overdue or in progress;
 *   lib/founder/queries.ts excludes this source from the founder's own task list;
 * - every change appends an `ops_activity_log` row (who, role, what) in the same transaction;
 * - delete is a soft delete (`deleted_at`).
 *
 * Concurrency: updates and deletes name the version they were based on (`updated_at` as
 * text). A transaction-scoped advisory lock serializes writers per scenario, and a stale
 * version is refused.
 *
 * Server-only. Never import from a client component.
 */
import { query, transaction, type TransactionClient } from '@/lib/db/postgres';
import type { AdminRole } from '@/lib/admin/adminAuth';
import { parseIncomeInputs, type IncomeInputs } from '@/lib/marketing/incomeModel';

export const INCOME_MODEL_SOURCE = 'income-model';
export const SCENARIO_NAME_MAX = 80;
export const SCENARIO_NOTE_MAX = 1000;

export type Scenario = {
  id: string;
  name: string;
  note: string;
  inputs: IncomeInputs;
  /** Opaque version token; send it back unchanged with the next write. */
  version: string;
  changedAt: string;
  changedByRole: AdminRole | null;
};

export type ScenarioActor = { memberId: string; role: AdminRole };

export type ScenarioDraft = { name: string; note: string; inputs: IncomeInputs };

export type WriteResult =
  | { ok: true; scenario: Scenario }
  | { ok: false; reason: 'conflict'; current: Scenario | null }
  | { ok: false; reason: 'not_found' };

type Row = {
  id: string;
  metadata: {
    name?: unknown;
    note?: unknown;
    inputs?: unknown;
    lastChangedBy?: { role?: AdminRole };
  } | null;
  version: string;
  changed_at: string;
};

const SELECT_COLUMNS = `id, metadata, updated_at::text AS version, to_json(updated_at)#>>'{}' AS changed_at`;

/** Stored rows are validated on the way out too; a malformed row is skipped, not trusted. */
function toScenario(row: Row): Scenario | null {
  const inputs = parseIncomeInputs(row.metadata?.inputs);
  const name = row.metadata?.name;
  if (!inputs || typeof name !== 'string') return null;
  const note = row.metadata?.note;
  return {
    id: row.id,
    name,
    note: typeof note === 'string' ? note : '',
    inputs,
    version: row.version,
    changedAt: row.changed_at,
    changedByRole: row.metadata?.lastChangedBy?.role ?? null,
  };
}

export async function listScenarios(): Promise<Scenario[]> {
  const r = await query<Row>(
    `SELECT ${SELECT_COLUMNS}
       FROM ops_tasks
      WHERE category = 'marketing'
        AND metadata->>'source' = $1
        AND deleted_at IS NULL
      ORDER BY created_at ASC`,
    [INCOME_MODEL_SOURCE],
  );
  return r.rows.map(toScenario).filter((s): s is Scenario => s !== null);
}

function metadataFor(draft: ScenarioDraft, actor: ScenarioActor) {
  return {
    source: INCOME_MODEL_SOURCE,
    name: draft.name,
    note: draft.note,
    inputs: draft.inputs,
    lastChangedBy: { memberId: actor.memberId, role: actor.role },
  };
}

async function logActivity(
  tx: TransactionClient,
  id: string,
  action: 'created' | 'updated' | 'deleted',
  actor: ScenarioActor,
  name: string,
) {
  await tx.query(
    `INSERT INTO ops_activity_log (entity_type, entity_id, action, details) VALUES ('task', $1, $2, $3)`,
    [id, action, JSON.stringify({ source: INCOME_MODEL_SOURCE, name, memberId: actor.memberId, role: actor.role })],
  );
}

export async function createScenario(draft: ScenarioDraft, actor: ScenarioActor): Promise<Scenario> {
  return transaction(async (tx) => {
    const i = await tx.query<Row>(
      `INSERT INTO ops_tasks (title, status, priority, category, owner, created_by, metadata)
       VALUES ($1, 'todo', 'normal', 'marketing', $2, $2, $3)
       RETURNING ${SELECT_COLUMNS}`,
      [`Income scenario: ${draft.name}`, actor.role, JSON.stringify(metadataFor(draft, actor))],
    );
    const saved = i.rows[0];
    await logActivity(tx, saved.id, 'created', actor, draft.name);
    return toScenario(saved)!;
  });
}

async function lockAndRead(tx: TransactionClient, id: string): Promise<Row | undefined> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${INCOME_MODEL_SOURCE}:${id}`]);
  const r = await tx.query<Row>(
    `SELECT ${SELECT_COLUMNS}
       FROM ops_tasks
      WHERE id = $1
        AND category = 'marketing'
        AND metadata->>'source' = $2
        AND deleted_at IS NULL
      FOR UPDATE`,
    [id, INCOME_MODEL_SOURCE],
  );
  return r.rows[0];
}

export async function updateScenario(
  id: string,
  expectedVersion: string,
  draft: ScenarioDraft,
  actor: ScenarioActor,
): Promise<WriteResult> {
  return transaction(async (tx) => {
    const row = await lockAndRead(tx, id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    if (row.version !== expectedVersion) {
      return { ok: false as const, reason: 'conflict' as const, current: toScenario(row) };
    }
    const u = await tx.query<Row>(
      `UPDATE ops_tasks SET title = $2, owner = $3, metadata = $4 WHERE id = $1 RETURNING ${SELECT_COLUMNS}`,
      [id, `Income scenario: ${draft.name}`, actor.role, JSON.stringify(metadataFor(draft, actor))],
    );
    await logActivity(tx, id, 'updated', actor, draft.name);
    return { ok: true as const, scenario: toScenario(u.rows[0])! };
  });
}

export async function deleteScenario(
  id: string,
  expectedVersion: string,
  actor: ScenarioActor,
): Promise<WriteResult> {
  return transaction(async (tx) => {
    const row = await lockAndRead(tx, id);
    if (!row) return { ok: false as const, reason: 'not_found' as const };
    const current = toScenario(row);
    if (row.version !== expectedVersion) {
      return { ok: false as const, reason: 'conflict' as const, current };
    }
    await tx.query(`UPDATE ops_tasks SET deleted_at = NOW() WHERE id = $1`, [id]);
    await logActivity(tx, id, 'deleted', actor, current?.name ?? '');
    return { ok: true as const, scenario: current! };
  });
}
