/**
 * R20 ledger → restore input (R20, #1793).
 *
 * `scripts/restore-governed.sh` used to take deletion authority only from the
 * restore TARGET. A restore into a fresh database (disaster recovery, or the
 * isolated-restore shape) therefore had no record of any deletion made after
 * the backup, and resurrected it. This module is the bridge from the existing
 * independent, HMAC-authenticated R20 ledger (`r20DeletionLedger.ts`) into the
 * governed restore transaction. It adds no new store: it verifies the ledger
 * (fail-closed: missing, unauthenticated, or stale against its high-water) and
 * renders its content-free rows as SQL that loads them into session-temporary
 * tables. The restore script then refuses a ledger that is older than the
 * dump's or the target's own deletion records, merges it, and sweeps.
 */

import { R20LedgerError, verifyR20DeletionLedger, type R20LedgerEnvelope, type R20LedgerPaths } from './r20DeletionLedger';

/** SQL literal for a verified, content-free ledger value. */
export function sqlLiteral(value: string | null): string {
  if (value === null) return 'NULL';
  if (typeof value !== 'string') throw new Error('R20_LEDGER_SQL_VALUE_INVALID');
  if (value.includes('\u0000')) throw new Error('R20_LEDGER_SQL_VALUE_INVALID');
  return `'${value.replace(/'/g, "''")}'`;
}

/** Render a verified envelope as temp-table SQL. Pure; exported for tests. */
export function renderLedgerRestoreSql(envelope: R20LedgerEnvelope, ledgerSha256: string): string {
  const L = sqlLiteral;
  const out: string[] = [];
  out.push('-- R20 ledger restore input (content-free; verified before rendering)');
  out.push('SET standard_conforming_strings = on;');
  out.push(`CREATE TEMP TABLE r20_ledger_meta (generation BIGINT NOT NULL, ledger_sha256 TEXT NOT NULL);`);
  out.push(`INSERT INTO r20_ledger_meta VALUES (${Number(envelope.generation)}, ${L(ledgerSha256)});`);
  out.push(`CREATE TEMP TABLE r20_ledger_manifests (id UUID PRIMARY KEY, reason_class TEXT NOT NULL, incident_ref TEXT, authorized_by TEXT NOT NULL, executed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL, note TEXT);`);
  out.push(`CREATE TEMP TABLE r20_ledger_scopes (id UUID PRIMARY KEY, manifest_id UUID NOT NULL, table_name TEXT NOT NULL, session_id TEXT, member_id TEXT, window_start TIMESTAMPTZ, window_end TIMESTAMPTZ);`);
  out.push(`CREATE TEMP TABLE r20_ledger_tombstones (id UUID PRIMARY KEY, manifest_id UUID NOT NULL, object_kind TEXT NOT NULL, object_id TEXT NOT NULL, tombstoned_at TIMESTAMPTZ NOT NULL);`);
  for (const r of envelope.payload.manifests) {
    out.push(`INSERT INTO r20_ledger_manifests VALUES (${L(r.id)}::uuid, ${L(r.reason_class)}, ${L(r.incident_ref)}, ${L(r.authorized_by)}, ${L(r.executed_at)}::timestamptz, ${L(r.created_at)}::timestamptz, ${L(r.note)});`);
  }
  for (const r of envelope.payload.scopes) {
    out.push(`INSERT INTO r20_ledger_scopes VALUES (${L(r.id)}::uuid, ${L(r.manifest_id)}::uuid, ${L(r.table_name)}, ${L(r.session_id)}, ${L(r.member_id)}, ${L(r.window_start)}::timestamptz, ${L(r.window_end)}::timestamptz);`);
  }
  for (const r of envelope.payload.tombstones) {
    out.push(`INSERT INTO r20_ledger_tombstones VALUES (${L(r.id)}::uuid, ${L(r.manifest_id)}::uuid, ${L(r.object_kind)}, ${L(r.object_id)}, ${L(r.tombstoned_at)}::timestamptz);`);
  }
  return `${out.join('\n')}\n`;
}

/** Verify the ledger (throws an R20LedgerError code on any failure) and render it. */
export function ledgerRestoreSql(paths?: R20LedgerPaths): {
  sql: string; generation: number; manifests: number; scopes: number; tombstones: number;
  /** Manifests honoured on an operator's administrative resolution (#1793 F2), not a verified purge. */
  administrativelyResolved: number;
} {
  const { envelope, ledgerSha256 } = paths ? verifyR20DeletionLedger(paths) : verifyR20DeletionLedger();
  // A write-ahead seal whose commit is not yet confirmed: its records may never
  // have existed, and acting on them would delete live rows. Settle it first
  // (any seal against the live database does: scripts/r20-ledger-reconcile.ts).
  if (envelope.pending) throw new R20LedgerError('R20_LEDGER_PENDING');
  return {
    sql: renderLedgerRestoreSql(envelope, ledgerSha256),
    generation: envelope.generation,
    manifests: envelope.payload.manifests.length,
    scopes: envelope.payload.scopes.length,
    tombstones: envelope.payload.tombstones.length,
    administrativelyResolved: (envelope.administrative_resolutions ?? []).reduce((n, r) => n + r.manifest_ids.length, 0),
  };
}
