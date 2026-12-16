/**
 * READING-DESK-01 — storage for the astrologer's reading.
 *
 * One reading per (owner, chart); the chart is one of the owner's saved charts
 * or, with a null chart id, the astrologer's own. Every statement is scoped by
 * the owner's verified member id, which the route resolves from the session;
 * the browser never names an owner. A saved chart that is not the owner's is
 * reported exactly as one that does not exist ('not_found').
 *
 * The document is stored only as ciphertext (lib/security/phiAccessors/
 * astroProReadings.ts, AAD bound to table, column, row id and owner). A row
 * that cannot be decrypted or no longer validates is reported as 'unreadable',
 * never as an empty reading. Nothing here logs content, and nothing here is
 * read by MAIA conversation or memory.
 */
import { randomUUID } from 'node:crypto';
import { query } from '@/lib/db/postgres';
import { decryptReadingContent, encryptReadingContent, type ReadingRow } from '@/lib/security/phiAccessors/astroProReadings';
import { validateReadingDoc, type ReadingDoc } from './proReading';
import { savedChartExists } from './proSavedCharts';

export interface StoredReading { doc: ReadingDoc; version: number; updatedAt: string }

export type GetReadingResult =
  | { status: 'ok'; reading: StoredReading | null }
  | { status: 'not_found' }
  | { status: 'unreadable' };

export type SaveReadingResult =
  | { status: 'saved'; version: number; updatedAt: string }
  | { status: 'conflict'; version: number | null }
  | { status: 'not_found' }
  | { status: 'invalid' };

/** Postgres SQLSTATE for a foreign key that refuses the row. */
const FOREIGN_KEY_VIOLATION = '23503';
const COLUMNS ='id, owner_member_id, saved_chart_id, content_enc, content_enc_meta, version, created_at, updated_at';
const iso = (value: string | Date) => (value instanceof Date ? value.toISOString() : String(value));

function selectRow(ownerId: string, chartId: string | null) {
  return chartId === null
    ? query<ReadingRow>(`SELECT ${COLUMNS} FROM astro_pro_readings WHERE owner_member_id = $1 AND saved_chart_id IS NULL`, [ownerId])
    : query<ReadingRow>(`SELECT ${COLUMNS} FROM astro_pro_readings WHERE owner_member_id = $1 AND saved_chart_id = $2`, [ownerId, chartId]);
}

/** The owner's own chart needs no check; a saved chart must be the owner's. */
async function chartIsOwners(ownerId: string, chartId: string | null): Promise<boolean> {
  return chartId === null || savedChartExists(ownerId, chartId);
}

export async function getReading(ownerId: string, chartId: string | null): Promise<GetReadingResult> {
  if (!(await chartIsOwners(ownerId, chartId))) return { status: 'not_found' };
  const row = (await selectRow(ownerId, chartId)).rows[0];
  if (!row) return { status: 'ok', reading: null };
  try {
    const text = decryptReadingContent(row.content_enc, row.content_enc_meta, { rowId: row.id, ownerMemberId: row.owner_member_id });
    const checked = validateReadingDoc(JSON.parse(text));
    if (!checked.ok) return { status: 'unreadable' };
    return { status: 'ok', reading: { doc: checked.doc, version: row.version, updatedAt: iso(row.updated_at) } };
  } catch {
    // Never log the cause: it can carry parts of the stored text.
    return { status: 'unreadable' };
  }
}

/**
 * Create the reading (expectedVersion null) or replace it (expectedVersion is
 * the version the caller read). A mismatch is a conflict and is never merged:
 * the caller is told the current version and decides.
 */
export async function saveReading(
  ownerId: string, chartId: string | null, doc: ReadingDoc, expectedVersion: number | null,
): Promise<SaveReadingResult> {
  const checked = validateReadingDoc(doc);
  if (!checked.ok) return { status: 'invalid' };
  if (expectedVersion !== null && (!Number.isInteger(expectedVersion) || expectedVersion < 1)) return { status: 'invalid' };
  if (!(await chartIsOwners(ownerId, chartId))) return { status: 'not_found' };

  const text = JSON.stringify(checked.doc);
  const existing = (await selectRow(ownerId, chartId)).rows[0];

  if (existing) {
    if (expectedVersion !== existing.version) return { status: 'conflict', version: existing.version };
    // The row id is unchanged, so the ciphertext stays bound to the same AAD.
    const { contentEnc, contentEncMeta } = encryptReadingContent(text, { rowId: existing.id, ownerMemberId: ownerId });
    const updated = await query<{ version: number; updated_at: string | Date }>(
      `UPDATE astro_pro_readings
          SET content_enc = $1, content_enc_meta = $2::jsonb, version = version + 1, updated_at = now()
        WHERE id = $3 AND owner_member_id = $4 AND version = $5
        RETURNING version, updated_at`,
      [contentEnc, contentEncMeta, existing.id, ownerId, expectedVersion],
    );
    if (updated.rows[0]) return { status: 'saved', version: updated.rows[0].version, updatedAt: iso(updated.rows[0].updated_at) };
    // Nothing updated: either another save moved the version, or the chart was
    // deleted meanwhile and took the reading with it. A gone chart is gone.
    if (!(await chartIsOwners(ownerId, chartId))) return { status: 'not_found' };
    return { status: 'conflict', version: (await selectRow(ownerId, chartId)).rows[0]?.version ?? null };
  }

  // Nothing is stored yet. A caller that believed there was something (it
  // named a version) is told it is gone rather than quietly recreating it.
  if (expectedVersion !== null) return { status: 'conflict', version: null };

  const id = randomUUID();
  const { contentEnc, contentEncMeta } = encryptReadingContent(text, { rowId: id, ownerMemberId: ownerId });
  // The chart's ownership is checked again inside the statement, so a chart
  // that was deleted or is not the owner's cannot gain a reading in a race.
  let inserted;
  try {
    inserted = await query<{ version: number; updated_at: string | Date }>(
      `INSERT INTO astro_pro_readings (id, owner_member_id, saved_chart_id, content_enc, content_enc_meta)
       SELECT $1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb
        WHERE $3::uuid IS NULL
           OR EXISTS (SELECT 1 FROM astrology_pro_saved_charts WHERE id = $3::uuid AND owner_member_id = $2::uuid)
       ON CONFLICT DO NOTHING
       RETURNING version, updated_at`,
      [id, ownerId, chartId, contentEnc, contentEncMeta],
    );
  } catch (error) {
    // The chart (or the member) was deleted after the check above passed: the
    // foreign key refuses the row (23503). That is a chart that is gone, not a
    // failed save. Anything else is still a failure for the route to report.
    if ((error as { code?: unknown } | null)?.code === FOREIGN_KEY_VIOLATION) return { status: 'not_found' };
    throw error;
  }
  if (inserted.rows[0]) return { status: 'saved', version: inserted.rows[0].version, updatedAt: iso(inserted.rows[0].updated_at) };
  // No row came back: either another save created it first, or the chart is gone.
  if (!(await chartIsOwners(ownerId, chartId))) return { status: 'not_found' };
  return { status: 'conflict', version: (await selectRow(ownerId, chartId)).rows[0]?.version ?? null };
}

/** Hard delete. 'deleted' is false when there was no reading to delete. */
export async function deleteReading(
  ownerId: string, chartId: string | null,
): Promise<{ status: 'ok'; deleted: boolean } | { status: 'not_found' }> {
  if (!(await chartIsOwners(ownerId, chartId))) return { status: 'not_found' };
  const result = chartId === null
    ? await query(`DELETE FROM astro_pro_readings WHERE owner_member_id = $1 AND saved_chart_id IS NULL RETURNING id`, [ownerId])
    : await query(`DELETE FROM astro_pro_readings WHERE owner_member_id = $1 AND saved_chart_id = $2 RETURNING id`, [ownerId, chartId]);
  return { status: 'ok', deleted: result.rows.length > 0 };
}
