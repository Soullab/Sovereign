# RELEASE 2026-12-08: review plan for its six migrations

**Date:** 2026-12-08
**Status:** BOUNDED INDEPENDENT REVIEW PLAN. This plan gives no deployment authority by itself.

**Founder authorization:** Kelly, in session on 2026-12-08:
- "Yes, deploy all", to deploying the release candidate including the Astrology Reading Desk.
- **"Yes, review then deploy"**, to running the independent migration review for these six
  migrations and then deploying.
- An admitted review licenses one migrate-before-swap sequence, for the exact pending set below
  and no other.

**Live old reader:** `9681eae062307ddbf4de0f52c54167947c4d8997` (`9681eae06`).
- Production has run it since 2026-12-08 17:05Z.
- The harness supplies it through the bundle's `MIGRATION_COMPATIBILITY_CONTEXT.json`.
- The deploy lane re-witnesses it immediately before mutation.

## Release candidate scope

The target is the commit that updates this plan on top of `5c01b273a`. That release head is a merge of
the running production line (`9681eae06`) with canonical `clean-main-no-secrets` at `beacecf34`,
plus a type-check baseline update, this plan (first added in `678d28134`) and a lockfile-only
dependency patch (`5c01b273a`: cross-spawn, dompurify, ws). Every migration below comes from
canonical. The production line adds none. The dependency patch changes no migration and no reader
file named below.

## Exact production-pending set

The production ledger (`schema_migrations`, 614 rows) was read on 2026-12-08 at about 21:05Z
(names only). Comparing it with the target's `database/migrations/*.sql` gives exactly these six,
in runner order:

1. `database/migrations/20261205000001_team_library_wu1.sql`
2. `database/migrations/20261205000002_practitioner_mail_grants.sql`
3. `database/migrations/20261205000003_soul_portrait_recipient_lock.sql`
4. `database/migrations/20261205000004_admin_support_role.sql`
5. `database/migrations/20261205000006_marketing_drafts.sql`
6. `database/migrations/20261206000001_astro_pro_readings.sql`

Each has a manual `_rollback.rollback` companion, which is not a `.sql` migration and is not run by
the deploy. If any other migration is pending when the deploy re-derives the set, the gate refuses.

## Production facts supplied to the reviewer

Read-only, 2026-12-08 about 21:05Z, counts and schema only:
- PostgreSQL 16.13.
- None of these tables exists: `team_library_sources`, `team_library_chunks`,
  `team_library_events`, `practitioner_mail_grants`, `practitioner_mail_reservations`,
  `soul_portrait_recipient_locks`, `marketing_drafts`, `marketing_draft_versions`,
  `marketing_draft_comments`, `marketing_draft_events`, `astro_pro_readings`.
- `members` has exactly one CHECK constraint mentioning `admin_role`. `members` has 101 rows.
- The running container reports `GIT_COMMIT=9681eae06`.

## Deployment ordering (as implemented in `scripts/deploy-production.sh`)

1. Exact target materialization.
2. Build and pre-swap image provenance.
3. Admitted migration review, compatibility and all-prefix compatibility.
4. Exact pending-set re-witness.
5. Exact old-reader re-witness.
6. The migrations run, **while the old reader is live**.
7. Rollback tags and candidate swap.
8. Running provenance, health and smoke tests (including the Co-Lab release gate).

A failed migration must leave the candidate unswapped and the old reader live.

## Independent review questions

1. **Additive.** For migrations 1, 2, 3, 5 and 6: establish that each creates only new objects
   (tables, indexes, functions, triggers on its own new tables). Establish that none alters, drops,
   rewrites or backfills an existing table or existing data.
2. **Migration 4 (`admin_support_role`).** It replaces the `members.admin_role` CHECK constraint with
   one named constraint admitting the same five values plus `admin_support`, with NULL still
   allowed. Establish that:
   - it widens and never narrows the allowed set;
   - every existing row stays valid;
   - it grants the role to no one;
   - the shape check refuses any unexpected state.
   Judge the lock it takes on `members` (ACCESS EXCLUSIVE for DROP/ADD CONSTRAINT, plus a validation
   scan of 101 rows) against the live reader.
3. **Lock-timeout law.** Each migration must set `lock_timeout` inside its transaction before any
   DDL. Name any foreign key that locks an existing table (for example `members`), and judge that
   lock.
4. **Old reader.** Establish from the exact old-reader files that the old reader never reads or
   writes any of the new tables. Establish that the widened constraint cannot change how the old
   reader behaves: it only admits a value the old reader never writes.
5. **Prefix compatibility.** The runner commits each migration independently. For every prefix
   (after 1, after 1–2, … after 1–6), establish that the schema is compatible with the exact old
   reader still being live.
6. **Target reader against the final schema.** For each new table, check that the target reader
   (`lib/teamLibrary/store.ts`, `lib/email/practitionerMailCapacity.ts`,
   `lib/soulPortrait/recipientLock.ts`, `lib/marketing/draftsState.ts`,
   `lib/astrology/proReadingStore.ts`) uses columns that exist with compatible types. Say whether
   each fails closed when its table is unreadable.
7. **Erasure.** Name any new foreign key to `members` with RESTRICT or NO ACTION. Judge whether
   `app/api/members/delete-account/route.ts` at target handles it as a held refusal rather than a
   500 or a false success.
8. **Rollback.** Release rollback is `scripts/deploy-production.sh rollback` to the previous image,
   leaving the schema in place. Judge that the old reader is safe with all six applied. Judge
   whether each manual `.rollback` script is safe: does it refuse, or lose data, when rows exist?

A verdict of `REVISE` or `BLOCKED` is lawful and must never be converted into approval.

## Minimum physical Reads

- this plan;
- `MIGRATION_COMPATIBILITY_CONTEXT.json`;
- each of the six `.sql` migrations above, and each of their six `_rollback.rollback` companions;
- `scripts/deploy-production.sh`;
- `scripts/run-sql-migrations.sh`;
- target `lib/teamLibrary/store.ts`;
- target `lib/email/practitionerMailCapacity.ts`;
- target `lib/soulPortrait/recipientLock.ts`;
- target `lib/marketing/draftsState.ts`;
- target `lib/astrology/proReadingStore.ts`;
- target `lib/admin/adminAuth.ts`;
- target `lib/admin/memberPermissions.ts`;
- target `app/api/members/delete-account/route.ts`;
- exact old-reader `lib/admin/adminAuth.ts`;
- exact old-reader `lib/admin/memberPermissions.ts`;
- exact old-reader `app/api/members/delete-account/route.ts`.

Old-reader paths live beneath `old-reader/<exact-old-reader-SHA>/...` in the bundle. A search can
help find files, or show that none references a table, but a search does not count as coverage.

## Required review JSON

The review carries the ordinary Review-Custody fields: `verdict`, `plan_sha256`, `trace_id` (the
reviewer session id), `reviewer`, `summary`, `findings`, `coverage.files` and `limitations`.

It also carries `migration_compatibility`:
- `instrument = migration-compatibility/v1`;
- `verdict` COMPATIBLE or INCOMPATIBLE;
- the exact full old-reader and target commits;
- `pending` = the six paths in order, each with its SHA-256;
- `old_reader_evidence` = the old-reader files read, each with repo path, SHA-256 and trace path;
- `rationale` and `limitations`;
- `failure_prefix_compatibility`, with `instrument = migration-prefix-compatibility/v1`. Its verdict
  may be `ALL_PREFIXES_COMPATIBLE` only if every prefix is established. It holds exactly **six**
  prefix entries, in order. Each is bound to its migration's path and SHA-256, with
  `through_path`, `through_sha256`, `rationale` and `limitations`.

## Existing evidence may inform, not substitute

- All six migrations reached canonical through merged PRs whose CI included "Empty database
  reconstruction".
- Co-Lab gate proof harness on the release candidate's gate (local, synthetic): 50 defeats,
  6 positives, 19 mutants, 0 not as expected.
- No independent review of these migrations was performed before this one.

This review covers the migration act only.

## Closing condition

An admitted `APPROVED` review with `COMPATIBLE` and `ALL_PREFIXES_COMPATIBLE` licenses the
migrate-before-swap sequence above for this exact pending set and no other. It does not state that
the migrations or the features are correct.
