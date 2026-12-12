// MAIA Ops — founder expense ledger: database access.
// Business costs only. Never member data, never card or bank details (see expenseLogic.ts).
import { query } from '@/lib/db/postgres';
import { logOpsActivity } from './queries';
import type { OpsExpense, ExpenseInput, ExpenseUpdate } from './expenseLogic';

const COLUMNS = `id, to_char(incurred_on, 'YYYY-MM-DD') AS incurred_on, vendor, description, category, amount_cents,
  currency, recurrence, status, source, reference, metadata, deleted_at, created_at, updated_at`;

const UPDATABLE: (keyof ExpenseUpdate)[] = [
  'incurred_on', 'vendor', 'description', 'category', 'amount_cents', 'currency', 'recurrence', 'status', 'source', 'reference',
];

/** Non-deleted expenses from `since` (YYYY-MM-DD) onward, newest first. */
export async function listExpenses(since: string, limit = 1000): Promise<OpsExpense[]> {
  const result = await query(
    `SELECT ${COLUMNS} FROM ops_expenses
     WHERE deleted_at IS NULL AND incurred_on >= $1::date
     ORDER BY incurred_on DESC, created_at DESC
     LIMIT $2`,
    [since, limit],
  );
  return result.rows as OpsExpense[];
}

export async function getExpense(id: string): Promise<OpsExpense | null> {
  const result = await query(`SELECT ${COLUMNS} FROM ops_expenses WHERE id = $1 AND deleted_at IS NULL`, [id]);
  return (result.rows[0] as OpsExpense) || null;
}

export async function createExpense(input: ExpenseInput): Promise<OpsExpense> {
  const result = await query(
    `INSERT INTO ops_expenses (incurred_on, vendor, description, category, amount_cents, currency, recurrence, status, source, reference)
     VALUES ($1::date, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING ${COLUMNS}`,
    [
      input.incurred_on,
      input.vendor,
      input.description ?? null,
      input.category ?? 'other',
      input.amount_cents,
      input.currency ?? 'USD',
      input.recurrence ?? 'one_off',
      input.status ?? 'paid',
      input.source ?? null,
      input.reference ?? null,
    ],
  );
  const expense = result.rows[0] as OpsExpense;
  logOpsActivity('expense', expense.id, 'created', { vendor: expense.vendor, amount_cents: expense.amount_cents });
  return expense;
}

export async function updateExpense(id: string, input: ExpenseUpdate): Promise<OpsExpense | null> {
  const existing = await getExpense(id);
  if (!existing) return null;

  const sets: string[] = [];
  const params: unknown[] = [];
  let idx = 1;
  for (const field of UPDATABLE) {
    if (input[field] !== undefined) {
      sets.push(field === 'incurred_on' ? `incurred_on = $${idx++}::date` : `${field} = $${idx++}`);
      params.push(input[field]);
    }
  }
  if (sets.length === 0) return existing;

  params.push(id);
  const result = await query(
    `UPDATE ops_expenses SET ${sets.join(', ')} WHERE id = $${idx} AND deleted_at IS NULL RETURNING ${COLUMNS}`,
    params,
  );
  const updated = (result.rows[0] as OpsExpense) || null;
  if (updated) {
    const action = input.status !== undefined && input.status !== existing.status ? 'status_changed' : 'updated';
    logOpsActivity('expense', id, action, { fields: Object.keys(input) });
  }
  return updated;
}

/** Soft delete: the row stays for the record and drops out of every list and total. */
export async function deleteExpense(id: string): Promise<boolean> {
  const result = await query(
    `UPDATE ops_expenses SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
    [id],
  );
  const ok = (result.rowCount ?? 0) > 0;
  if (ok) logOpsActivity('expense', id, 'deleted');
  return ok;
}
