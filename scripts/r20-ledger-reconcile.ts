/**
 * Settle the R20 deletion ledger against the LIVE database (DATABASE_URL).
 *
 * A write-ahead Sanctuary purge seals the ledger inside its own transaction and
 * marks what it added as pending. The purge confirms right after commit; if
 * that confirmation did not run (crash, or a failure after the seal), the
 * ledger stays pending and a governed restore refuses (R20_LEDGER_PENDING).
 * This runs one ordinary seal, which settles it: committed records stand,
 * records of a transaction that aborted are dropped. Anything that cannot be
 * determined refuses (R20_LEDGER_PENDING_UNRESOLVED). Prints codes only.
 *
 * Disaster recovery (#1793 F2), when the cluster the pending seal ran in no
 * longer exists, so it can never be settled. Operator-only, two steps, against
 * the CURRENT cluster (DATABASE_URL), with R20_ORIGINAL_DATABASE_URL set to the
 * ORIGINAL cluster's address: both steps probe it, and refuse if it answers
 * (as the pending seal's cluster: settle it there instead; as another cluster:
 * the address is wrong). An unreachable address is not proof the cluster is
 * gone: if a later seal ever runs on it, the resolution withdraws itself and
 * that seal settles the transaction the ordinary way.
 *   1. --plan-resolution       verifies, refuses if the pending cluster is still
 *                              here, prints a confirmation bound to this ledger
 *                              generation. Writes nothing.
 *   2. R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED=true \
 *      --resolve-pending-as-committed <authorizer> <confirmation>
 * Step 2 keeps the pending records as committed (a restore honours them; it can
 * never resurrect) and records an administrative resolution in the signed
 * ledger, distinct from a verified purge. Follow the operator runbook.
 */
import { transaction } from '@/lib/db/postgres';
import {
  type R20OriginalClusterProbe,
  R20LedgerError,
  planPendingR20Resolution,
  r20LedgerErrorCode,
  resolvePendingR20SealAsCommitted,
  sealR20DeletionLedger,
} from '@/lib/recovery/r20DeletionLedger';

const [flag, a1, a2] = process.argv.slice(2);
const fail = (e: unknown) => { console.error(r20LedgerErrorCode(e)); process.exit(3); };

/**
 * Connect to the original cluster's address once, briefly. Only a host that is
 * absent or not answering counts as unreachable; a refusal by a live server
 * (password, TLS, unknown database) does not, so a mistyped address cannot
 * pass for a lost cluster.
 */
const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'EAI_AGAIN']);
const probeOriginal: R20OriginalClusterProbe = async () => {
  const url = process.env.R20_ORIGINAL_DATABASE_URL;
  if (!url) throw new Error('R20_ORIGINAL_DATABASE_URL_REQUIRED');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Client } = require('pg');
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
  } catch (err) {
    const code = (err as { code?: string })?.code;
    // Only this client's own connect timeout; a live server's error that
    // merely mentions a timeout must not pass for a lost cluster.
    const timedOut = (err as Error)?.message === 'timeout expired';
    if ((code && UNREACHABLE_CODES.has(code)) || timedOut) return { reachable: false };
    throw new R20LedgerError('R20_ORIGINAL_PROBE_INCONCLUSIVE');
  }
  try {
    const r = await client.query('SELECT system_identifier::text AS system_id FROM pg_control_system()');
    return { reachable: true, system_id: String(r.rows[0]?.system_id ?? '') };
  } finally {
    await client.end().catch(() => {});
  }
};
if ((flag === '--plan-resolution' || flag === '--resolve-pending-as-committed') && !process.env.R20_ORIGINAL_DATABASE_URL) {
  console.error('R20_LEDGER_RESOLVE_ORIGINAL_URL_REQUIRED');
  process.exit(3);
}

if (flag === '--plan-resolution') {
  transaction((tx) => planPendingR20Resolution(tx, probeOriginal))
    .then((r) => { console.log(`R20 pending seal on an unavailable cluster: generation=${r.generation} manifests=${r.manifestIds} confirmation=${r.confirmation}`); process.exit(0); })
    .catch(fail);
} else if (flag === '--resolve-pending-as-committed') {
  transaction((tx) => resolvePendingR20SealAsCommitted(tx, { authorizedBy: a1 ?? '', confirmation: a2 ?? '', probeOriginal }))
    .then((r) => { console.log(`R20 pending seal kept as committed (administrative resolution): generation=${r.generation} manifests=${r.manifestIds}`); process.exit(0); })
    .catch(fail);
} else if (flag !== undefined) {
  console.error('usage: r20-ledger-reconcile.ts [--plan-resolution | --resolve-pending-as-committed <authorizer> <confirmation>]');
  process.exit(2);
} else {
  sealR20DeletionLedger()
    .then((r) => { console.log(`R20 ledger settled: generation=${r.generation} changed=${r.changed}`); process.exit(0); })
    .catch(fail);
}
