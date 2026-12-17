# Writer's Studio beta feedback: migration independent review plan (2026-12-13)

**Authority:** founder approval "Approve migration" (2026-12-13), for WRITERS-STUDIO-SMALL-BETA-01 / B3. That approval sends production use of the migration through this review and the single release approval. This plan governs only the review of the one production-pending migration. It confers no other authority.

**Old reader (running in production):** `41707d539ba86d0cd740c8fa86dc4ceb625c2295`
**Target reader:** the commit that contains this plan.
**Deploy lane:** `scripts/deploy-production.sh deploy <target>`. Migrate while the old reader is live, then swap to the target reader.

## Production-pending migration (exactly one)

`database/migrations/20261213000001_writer_studio_beta_feedback_publish_listen.sql`

Inside one transaction with `SET LOCAL lock_timeout = '5s'`, it drops and re-adds `writer_studio_beta_feedback_studio_mode_check`, widening the allowed values from `home, write, develop, review` to `home, write, develop, review, publish, listen` (NULL stays allowed). It changes nothing else.

The old reader already depends on the widened set: it sends `publish` and `listen`, which the current constraint rejects, so those notes fail with a 500 today. So the widened check is needed by both readers. A code rollback keeps it, and the rollback file is for a deliberate schema reversal only.

Harness observation, read-only, 2026-12-13:
- Production `writer_studio_beta_feedback` holds 0 rows. Its check constraints are `note_check`, `orientation_context_check`, `signal_check` and `studio_mode_check`.
- Comparing the target tree's migration files with the production `schema_migrations` ledger leaves exactly this one file pending.
- The release lane applied, re-applied, rolled back and re-applied the migration on a throwaway PostgreSQL 17 cluster.

## Minimum physical Reads

Target paths (bundle root):

- `docs/programme/WS_BETA_FEEDBACK_MIGRATION_REVIEW_PLAN_2026-12-13.md` (this plan)
- `MIGRATION_COMPATIBILITY_CONTEXT.json`
- `database/migrations/20261213000001_writer_studio_beta_feedback_publish_listen.sql`
- `database/migrations/20261213000001_writer_studio_beta_feedback_publish_listen_rollback.rollback`
- `app/api/sovereign/writers-studio/beta-feedback/route.ts`
- `lib/constellation/learningReportServer.ts`
- `scripts/run-sql-migrations.sh`

Old reader paths (under `old-reader/<old reader SHA>/`):

- `app/api/sovereign/writers-studio/beta-feedback/route.ts`: the only old-reader code that writes `writer_studio_beta_feedback`. Found by a harness repository search; record it as a limitation if you rely on it.
- `lib/constellation/learningReportServer.ts`: the old-reader read path.

## Independent review questions

1. Does the migration only widen the allowed `studio_mode` values? Does it alter, drop or rewrite any other column, row or constraint?
2. Will it apply on production PostgreSQL: idempotency (`DROP CONSTRAINT IF EXISTS`), validation of existing rows, and lock behaviour under `lock_timeout`?
3. Old-reader compatibility in the migrate→swap window: every value the old reader can write is still allowed. Can any old-reader write or read fail?
4. Failure prefixes: if the transaction fails, is production left exactly as before?
5. Is the rollback file correct and safe? Note that it sets `studio_mode` to NULL on publish and listen rows, keeping the notes. Is it needed for a code rollback?

APPROVED, REVISE and BLOCKED are all lawful verdicts.
