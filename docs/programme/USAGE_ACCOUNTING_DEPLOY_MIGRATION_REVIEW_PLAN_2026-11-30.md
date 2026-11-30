# USAGE-ACCOUNTING-01 deploy 2026-11-30: review plan for its one migration

**Date:** 2026-11-30
**Status:** BOUNDED INDEPENDENT REVIEW PLAN. This plan gives no deployment authority by itself.
**Owner record:** Soullab/Sovereign#2422 (USAGE-ACCOUNTING-01).

**Founder authorization:** Kelly, in session on 2026-11-30.
- After #2506 was opened, the founder answered **"Yes, update and land"** and then, asked about the
  four release steps (rotate `CRON_SECRET`, deploy, schedule the reconcile job, witness),
  **"complete all 4"**.
- That covers an independent review of this migration and, if the review is admitted, a full deploy
  of canonical with this migration.
- An admitted review licenses one migrate-before-swap sequence, for the exact pending set below and
  no other.

**Live old reader:** `0dff1abc2effe1ae7d92dc6f916c99d6a9449812` (`0dff1abc2`).
- Production has run it since 2026-11-30 18:53Z (cut over by another lane), as image
  `sha256:dceeb6dabaf0c646cf749b2dd36a8b5106cd202eb784ab2450e8c243379abf39`.
- The rollback image `maia-sovereign:previous` is
  `sha256:0920e32b5d97ee230f92ab7a7830ee663eff5d8c904866571a8b27f15151bf6f` (`GIT_COMMIT=f2c9dd5b5`).
- The harness supplies the old reader through the bundle's `MIGRATION_COMPATIBILITY_CONTEXT.json`.
- The deploy lane re-witnesses it immediately before mutation.

## Release candidate scope

The target is the canonical commit that merges the PR carrying this plan. It must differ from
`3adf3e1cd2ac6eafe5323528e736774f7f65895b` (`3adf3e1cd`, the #2506 merge) by this one Markdown file
only.

First-parent merges on canonical since the old reader:

| PR | What it touches | Application code? | Migration? |
|---|---|---|---|
| #2506 | `lib/limits/usageAccounting.ts`, `app/api/cron/usage-reconcile/route.ts`, two test files, **this migration** and its rollback | yes | **yes** |

`git diff --stat 0dff1abc2 3adf3e1cd` is those six files and nothing else.

## Exact production-pending set

The production ledger (`schema_migrations`, 613 rows) was read on 2026-11-30 at about 19:00Z and
compared with every `.sql` file in `database/migrations/` at `3adf3e1cd`. One migration is pending:

1. `database/migrations/20261130000002_usage_accounting_truth.sql`
   sha256 `6fd65841b8fe5ee9abbabfe7be0ae7f63bf40628366437ca4c7dc0e0c7069bfa`

Its rollback is `database/migrations/20261130000002_usage_accounting_truth_rollback.rollback`
(sha256 `ddbb81f57d63029a651048e48c06c2a99df1eeb444597bb239db810ff315d470`). It sits in the same
directory, but `scripts/run-sql-migrations.sh` selects only `/app/database/migrations/*.sql`, so the
runner never applies it. The reviewer should confirm that.

## What the migration does

It opens `BEGIN`, then `SET LOCAL lock_timeout = '5s'`, then:

1. **Guard.** Raises if `conversation_turns` or `usage_daily` is missing.
2. **View `usage_turns_truth_daily`** (`CREATE OR REPLACE VIEW`): `user_id`, UTC day, and the count of
   `role = 'user'` rows from `conversation_turns`, grouped. It stores nothing.
3. **Table `usage_daily_aggregate`** (`CREATE TABLE IF NOT EXISTS`):
   - `usage_date DATE PRIMARY KEY`;
   - `member_turns`, `anon_turns`, `unattributed_turns`, `active_members`, `active_anon`, all `INTEGER NOT NULL CHECK (>= 0)`;
   - `written_at`.
   - It has no identity, content or token column.
4. **Write-once trigger.** Creates `usage_daily_aggregate_refuse_update()` and a
   `BEFORE UPDATE` row trigger that raises. `DELETE` is deliberately not refused.
5. **Shape check.** Raises if the aggregate has a `member_id`, `anon_id`, `user_id`, `session_id` or
   `content` column.
6. `COMMIT`.

It alters no existing table, drops nothing, rewrites no row and backfills nothing. A re-run is safe:
the view and function use `CREATE OR REPLACE`, the table uses `IF NOT EXISTS`, and the trigger uses
`DROP TRIGGER IF EXISTS` before it is created.

## Production facts supplied to the reviewer

These were read-only, counts and schema only, taken 2026-11-30 at about 19:00Z. They contain no
member content.

- **Database:** PostgreSQL 16.13.
- **Not yet present:** `usage_daily_aggregate`, `usage_turns_truth_daily`, and any function named
  `usage_daily_aggregate_refuse_update`.
- **`usage_daily`:** 479 rows. Constraints:
  - `usage_daily_member_id_usage_date_key` UNIQUE (member_id, usage_date);
  - `usage_daily_anon_id_usage_date_key` UNIQUE (anon_id, usage_date);
  - `usage_daily_identity` CHECK (exactly one of member_id / anon_id);
  - `usage_daily_member_id_fkey` FK → members(id) ON DELETE CASCADE.
- **`conversation_turns`:** 44,340 rows. Distinct `user_id` on member utterances:
  - 186 are uuid-shaped, of which 140 have no `members` row;
  - 19 are `anon:`-prefixed;
  - 20 have another shape.
- **`members.id`:** `uuid`.
- **Ledger:** `20261130000002_usage_accounting_truth.sql` is not recorded.

## Deployment ordering (as implemented in `scripts/deploy-production.sh`)

1. Exact target materialization.
2. Build and pre-swap image provenance.
3. Admitted migration review, compatibility and all-prefix compatibility.
4. Exact pending-set re-witness.
5. Exact old-reader re-witness.
6. The migration runs, **while the old reader is live**.
7. Rollback tags and candidate swap.
8. Running provenance, health and smoke tests.

A failed migration must leave the candidate unswapped and the old reader live.

## Independent review questions

1. **Additive.** Establish that the migration changes no existing table or row. Is any statement a
   lock on, or a rewrite of, `conversation_turns` or `usage_daily`? `CREATE VIEW` reads catalog
   entries for `conversation_turns`. Judge whether it takes any lock that would block the live
   writers, given `lock_timeout = '5s'`.
2. **Lock-timeout law.** Is `lock_timeout` set inside the file's own transaction before any DDL?
   Judge that against how `scripts/run-sql-migrations.sh` invokes each file.
3. **Old reader against the final schema.** The old-reader code that touches `usage_daily` or
   `conversation_turns` must be unaffected by a new view, a new table and a new function. Confirm
   that no old-reader path selects from the new names or depends on a view or table count. The
   files are `lib/limits/LimitsEnforcer.ts`, `lib/memory/stores/TurnsStore.ts` and
   `lib/marketing/incomeActuals.ts`; confirm by search.
4. **Prefix compatibility.** There is one migration and one transaction, so prefix 1 is the whole
   set. Establish that it is compatible with the exact old reader still being live.
5. **Target reader against the final schema.** In `lib/limits/usageAccounting.ts`:
   - `reconcileUsageCache` inserts into `usage_daily` with `ON CONFLICT (member_id, usage_date)` and
     `(anon_id, usage_date)`. Do those match the production unique constraints exactly?
   - Do its inserts satisfy `usage_daily_identity`, which needs exactly one of member_id / anon_id?
   - Does joining `members` keep it clear of `usage_daily_member_id_fkey` for the 140 uuid ids with
     no member row?
   - Is the `user_id::uuid` cast reached only for rows that pass the uuid regex? Judge the
     `AS MATERIALIZED` CTE and the WHERE ordering. A cast error would fail the whole statement.
   - `snapshotClosedDays` uses `INSERT … ON CONFLICT (usage_date) DO NOTHING`. Is the write-once
     trigger ever reached on that path?
   - `readAggregate`: does suppression cover every category of people?
6. **Over-count and under-count.** The reconciler only raises (`GREATEST`) and only counts turns
   older than `SETTLE_MS` (10 min). Argue whether the cache can exceed the settled truth, given the
   at-save increment in `TurnsStore` / `LimitsEnforcer.recordUsage`. Then argue whether a missed
   count is always recovered within the 2-day window. Name every case that falls outside it, such as
   downtime longer than 2 days.
7. **Effect on members.** The dignity pause reads `usage_daily.text_turns`. Raising the cache to the
   truth can bring a member to the pause sooner than today's undercount would. Confirm that the
   pause threshold is unchanged, that the reconciler never lowers a count, and that it never touches
   tokens or voice columns.
8. **Content and privacy boundary.**
   - The truth view and the reconciler must read only `user_id`, `role` and `created_at` from
     `conversation_turns`, never `content`.
   - The aggregate must hold no identity.
   - The cron route must return aggregates only and must refuse without `CRON_SECRET`, with no
     development bypass.
   - Sanctuary turns are never saved, so they never appear.
9. **Erasure ruling.** By founder ruling on #2422, the aggregate survives erasure and raw turns do
   not. Confirm that the view follows erasure, because it stores nothing, and that the aggregate
   holds nothing that identifies a person.
10. **Rollback.** Rollback is `scripts/deploy-production.sh rollback` to the previous image, with the
    schema left in place.
    - Judge what the old reader does with the new objects present (Q3).
    - Judge the manual `.rollback` script: does it refuse while any aggregate row exists, then drop
      trigger, function, table and view, and remove the ledger row?
11. **Gaps.** Name anything the write-once trigger does not cover (`DELETE`, `TRUNCATE`) and say
    whether it matters for this deploy.

A verdict of `REVISE` or `BLOCKED` is lawful and must never be converted into approval.

## Minimum physical Reads

- this plan;
- `MIGRATION_COMPATIBILITY_CONTEXT.json`;
- `database/migrations/20261130000002_usage_accounting_truth.sql`;
- `database/migrations/20261130000002_usage_accounting_truth_rollback.rollback`;
- `database/migrations/20260203000006_usage_enforcement.sql`;
- `database/migrations/015_conversation_turns.sql`;
- `scripts/deploy-production.sh`;
- `scripts/run-sql-migrations.sh`;
- target `lib/limits/usageAccounting.ts`;
- target `app/api/cron/usage-reconcile/route.ts`;
- target `lib/limits/LimitsEnforcer.ts`;
- target `lib/memory/stores/TurnsStore.ts`;
- target `__tests__/usage-accounting-truth.pg.test.ts`;
- exact old-reader `lib/limits/LimitsEnforcer.ts`;
- exact old-reader `lib/memory/stores/TurnsStore.ts`;
- exact old-reader `lib/marketing/incomeActuals.ts`.

Old-reader paths live beneath `old-reader/<exact-old-reader-SHA>/...` in the bundle. Search may help
find files but does not count as coverage.

## Required review JSON

The review carries the ordinary Review-Custody fields: `verdict`, `plan_sha256`, `trace_id` (the
reviewer session id), `reviewer`, `summary`, `findings`, `coverage.files` and `limitations`.

It also carries `migration_compatibility`:
- `instrument = migration-compatibility/v1`;
- `verdict` COMPATIBLE or INCOMPATIBLE;
- the exact full old-reader and target commits;
- `pending` = the one path with its SHA-256;
- `old_reader_evidence` = the old-reader files read, each with repo path, SHA-256 and trace path;
- `rationale` and `limitations`;
- `failure_prefix_compatibility`, with `instrument = migration-prefix-compatibility/v1`. Its verdict
  may be `ALL_PREFIXES_COMPATIBLE` only if the prefix is established. It holds exactly **one**
  prefix entry, bound to the migration's path and SHA-256, with `through_path`, `through_sha256`,
  `rationale` and `limitations`.

## Existing evidence may inform, not substitute

- **#2506:** CI was 11/11 green. There are no TypeScript regressions.
- **Throwaway PostgreSQL 14 cluster:** 10/10 database proofs pass, three runs in a row. They cover:
  - an injected counter failure, recovered exactly once;
  - 20 parallel replays;
  - the reconciler racing writers;
  - never lowering a count;
  - anon ids;
  - a uuid with no member row;
  - Sanctuary;
  - the aggregate: written once, rewrite refused, survives erasure, no identity columns.
  The migration was applied twice cleanly. The concurrency proof found a double count before
  `SETTLE_MS` existed, which shows the hazard is real. The cluster was pg14, not pg16.
- **Approval:** the founder authorized this release in session. No Mentor approval and no
  independent Class A review of #2506's code is claimed here, beyond what this migration review
  covers.

This review covers the migration act and the target code that reads or writes the migrated objects.

## Closing condition

An admitted `APPROVED` review with `COMPATIBLE` and `ALL_PREFIXES_COMPATIBLE` licenses the
migrate-before-swap sequence above, for this exact pending set and no other. It is not a statement
that the migration or the feature is correct.
