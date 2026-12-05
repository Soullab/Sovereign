# WS-PAIRED-RECOVERY-01 — paired Writer Source recovery point (draft, default off)

**Standing:** DRAFT engineering candidate (proposal P-C1). Not scheduled, not installed, never run against
production. The production path refuses before touching anything while `PROD_RECIPIENT` is empty, and
setting it is a reviewed source change that needs the founder's authorization of the backup recipient key.
Governed by #1791 (WS-BACKUP-ERASURE-01), which this draft does **not** satisfy on its own (see the gap below).

## What it does

`scripts/ops/writer-source-paired-recovery.py capture` produces one recovery point from one database snapshot:

1. One read-only SQL statement (one MVCC snapshot) reads `manuscript_source_arrivals`,
   `writer_source_landing_intents` and the list of `ARRIVAL_RECORDED` objects. Inconsistent rows refuse.
2. The vault is streamed read-only (#1789's unprivileged, no-network container) for the
   `manuscript-sources/` namespace only. Only objects the snapshot references are kept; each must match the
   recorded ciphertext SHA-256 and size. An absent, changed, linked, duplicated or non-regular object refuses,
   and nothing is published.
3. Both parts are encrypted in the pipe to one OpenPGP recipient (plaintext never touches disk). The database
   part carries a `soullab.writer.source-recovery-manifest.v1` manifest with both generation hashes, so it
   can enter the existing recovery-authority chain (`lib/recovery/writerSourceRecoveryAuthority.ts`).
4. `pairing.json` (hashes and counts only, plus `sha256(artifact_ref)` per object) and both parts are published
   together by one directory rename.

`verify DIR` decrypts with the private key and checks ciphertext, plaintext, manifest and object pairing.
`affected --ref REF DIR...` finds the recovery points that hold a Work after Delete Work, without decrypting.

Recovery of a Work needs **both** the recovery point's private key **and** the Writer Source KMS key and
AWS credential, because vault objects stay app-encrypted and their wrapped data keys live in the database part.

## Fictional witness

`bash scripts/ops/test-writer-source-paired-recovery.sh`: throwaway PostgreSQL (no network) with the two real
table definitions from `database/migrations`, fictional rows and random fictional "ciphertext", throwaway key.
It covers: paired pass; cold-key verify; capture host cannot decrypt; no text, file name or ref at rest;
skew refusals (object deleted, grown, flipped after the snapshot; hard link; inconsistent rows) with nothing
published; tamper detection; Delete Work after capture; production and fixture bounds.

## Recorded gap (#1791)

After Delete Work, the deleted Work's object **and** its wrapped key remain in every earlier recovery point until
that point is destroyed. This draft only makes the affected points findable. Whether a bounded, disclosed
window is acceptable, or the Writer's Studio paid launch is held until per-Work erasure exists, is a founder ruling.

## Not proven

Decryption of objects through the real KMS key; a staged restore; behaviour on minisforum's GNU tar and CIFS
mount; any production run. Each needs its own authorization (#1791 steps D–G).
