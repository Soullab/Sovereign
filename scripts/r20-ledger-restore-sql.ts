/**
 * Called by scripts/restore-governed.sh. Verifies the independent R20 deletion
 * ledger (R20_LEDGER_FILE, R20_HIGH_WATER_FILE, R20_LEDGER_KEY_FILE) and writes
 * its content-free rows as temp-table SQL to the file named in argv[2].
 * Exit 0 only on a verified ledger. On any failure: exit 3 and a bounded code
 * on stderr (never a path or a key). Reads no database.
 */
import * as fs from 'node:fs';
import { ledgerRestoreSql } from '@/lib/recovery/r20LedgerRestoreSql';
import { r20LedgerErrorCode } from '@/lib/recovery/r20DeletionLedger';

const out = process.argv[2];
if (!out) {
  console.error('R20_LEDGER_RESTORE_OUTPUT_MISSING');
  process.exit(3);
}
try {
  const r = ledgerRestoreSql();
  fs.writeFileSync(out, r.sql, { mode: 0o600 });
  console.log(`R20 ledger verified: generation=${r.generation} manifests=${r.manifests} scopes=${r.scopes} tombstones=${r.tombstones} administratively_resolved=${r.administrativelyResolved}`);
} catch (error) {
  console.error(r20LedgerErrorCode(error));
  process.exit(3);
}
