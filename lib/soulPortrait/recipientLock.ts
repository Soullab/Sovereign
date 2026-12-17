/**
 * SOUL-PORTRAIT-RECIPIENT-LOCK-01 — founder ruling 2026-12-05: "Lock to first recipient".
 *
 * A sent portrait may be emailed again only to the address that first received it. A different
 * address needs a fresh consent attestation, which then moves the lock to that address.
 *
 * Only a keyed HMAC fingerprint of the address is stored (lib/email/ledger/fingerprint.ts),
 * never the address. Fails closed: with no fingerprint key, or a database error, the answer is
 * 'unavailable' and the caller must not send.
 */

import { query } from '@/lib/db/postgres';
import { fingerprintRecipient } from '@/lib/email/ledger/fingerprint';

export type RecipientLockDecision = 'allowed' | 'attestation_required' | 'unavailable';

export async function checkPortraitRecipient(args: {
  portraitId: string;
  recipientEmail: string;
  /** The practitioner attested, in this request, that this recipient consented. */
  attested: boolean;
  memberId: string;
}): Promise<RecipientLockDecision> {
  const fp = fingerprintRecipient(args.recipientEmail);
  if (!fp) return 'unavailable';

  try {
    if (args.attested) {
      // Attestation for this address: set or move the lock to it.
      await query(
        `INSERT INTO soul_portrait_recipient_locks
           (portrait_id, recipient_fingerprint, key_version, locked_by_member_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (portrait_id) DO UPDATE
           SET recipient_fingerprint = EXCLUDED.recipient_fingerprint,
               key_version = EXCLUDED.key_version,
               locked_by_member_id = EXCLUDED.locked_by_member_id,
               updated_at = NOW()`,
        [args.portraitId, fp.fingerprint, fp.keyVersion, args.memberId],
      );
      return 'allowed';
    }

    const { rows } = await query(
      `SELECT recipient_fingerprint, key_version FROM soul_portrait_recipient_locks WHERE portrait_id = $1`,
      [args.portraitId],
    );
    const lock = rows[0] as { recipient_fingerprint?: string; key_version?: number } | undefined;
    // No lock yet, a different address, or a fingerprint from an older key: all need attestation.
    if (lock && lock.recipient_fingerprint === fp.fingerprint && Number(lock.key_version) === fp.keyVersion) {
      return 'allowed';
    }
    return 'attestation_required';
  } catch (err) {
    console.error('[soul-portrait/recipient-lock] check failed', {
      errorClass: err instanceof Error ? err.name : typeof err,
      code: (err as { code?: string })?.code ?? null,
    });
    return 'unavailable';
  }
}
