# Voice turn events: migration independent review plan (2026-12-14)

**Authority:** release preparation only. This plan governs the review of the one production-pending migration. It authorizes no migration, build or cutover; each of those needs the founder's yes naming the exact commit.

**Old reader (running in production):** `926ba3d264184f747afa9a5104caee76870d443f`
**Target reader:** the commit that contains this plan.
**Deploy lane:** `scripts/deploy-production.sh migrate <target>` while the old reader is live, then `prepare-maia` and `cutover-maia`.

## Production-pending migration (exactly one)

`database/migrations/20261213000002_voice_turn_events.sql`

Inside one transaction with `SET LOCAL lock_timeout = '5s'`, it creates the new table `voice_turn_events` with two indexes and a comment. The table has a nullable foreign key to `members(id)` with `ON DELETE CASCADE`. It alters no existing table.

Harness observations, read-only, 2026-12-14:
- Production runs PostgreSQL 16.13. `voice_turn_events` does not exist there, and `members.id` is `uuid`.
- Comparing the target tree's migration files with the production `schema_migrations` ledger leaves exactly this one file pending.
- A repository search found no reference to `voice_turn_events` in the old reader.
- The migration has NOT been rehearsed on a throwaway database. Record this as a limitation.

## Minimum physical Reads

Target paths (bundle root):

- `docs/programme/VOICE_TURN_EVENTS_MIGRATION_REVIEW_PLAN_2026-12-14.md` (this plan)
- `MIGRATION_COMPATIBILITY_CONTEXT.json`
- `database/migrations/20261213000002_voice_turn_events.sql`
- `database/rollbacks/20261213000002_voice_turn_events_ROLLBACK.sql`
- `lib/voice/voiceTurnEvents.ts`
- `app/api/telemetry/client/route.ts`
- `scripts/run-sql-migrations.sh`

Old reader paths (under `old-reader/<old reader SHA>/`):

- `app/api/telemetry/client/route.ts`: the old reader's version of the only route that writes the new table in the target.
- `app/api/members/delete-account/route.ts`: the old-reader path that deletes `members` rows, which the new foreign key points at.

## Independent review questions

1. Is the migration purely additive? Does it alter, drop or rewrite any existing table, row or constraint?
2. Will it apply on production PostgreSQL 16: idempotency, the migration runner's own transaction wrapper, and the lock the foreign key takes on `members` under `lock_timeout`?
3. Old-reader compatibility in the migrate-then-swap window: can any old-reader read or write fail, including member creation and account deletion?
4. Failure prefixes: if the transaction fails, is production left exactly as before?
5. Is the rollback file correct and safe, and is it outside the directory the migration runner applies from? Is it needed for a code rollback?

APPROVED, REVISE and BLOCKED are all lawful verdicts.
